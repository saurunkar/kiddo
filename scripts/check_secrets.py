#!/usr/bin/env python3
"""Pure-Python secret, forbidden-filename, and Android policy scanner.

Modes:
  --all      Scan all non-ignored files in the repository.
  --staged   Scan git-staged files (index blobs and paths).
  --commits  Scan unpushed git commits (diff added lines and changed paths).

Prints ONLY `<path>:<line> <RULE_ID>` for each finding (never prints secret values).
Exits 0 when clean, 1 when findings are detected.
"""

from __future__ import annotations

import argparse
import fnmatch
import math
import os
import re
import subprocess
import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

IGNORED_DIRS: frozenset[str] = frozenset(
    {".venv", ".git", "WORK_Repos", "__pycache__", ".pytest_cache", "node_modules", "dist"}
)

# Files where documented glob literals (e.g. client_secret*.json) are allowed.
DOC_AND_IGNORE_FILES: frozenset[str] = frozenset(
    {"TRD.md", ".gitignore", ".dockerignore", ".gcloudignore"}
)

# Secret regex rules — constructed without embedding literal matched tokens.
_PEM_HEADER = r"-----BEGIN\s+(?:[A-Z0-9]+\s+)*PRIVATE\s+KEY-----"
_SA_TYPE_FIELD = r'"type"\s*:\s*"service_account"'

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("SEC-GOOGLE-API-KEY", re.compile(r"AIza[0-9A-Za-z\-_]{35}")),
    ("SEC-GOOGLE-AQ-API-KEY", re.compile(r"\bAQ\.[0-9A-Za-z\-_]{30,}\b")),
    ("SEC-GOOGLE-OAUTH-TOKEN", re.compile(r"ya29\.[0-9A-Za-z\-_]{10,}")),
    ("SEC-PRIVATE-KEY-PEM", re.compile(_PEM_HEADER)),
    ("SEC-GCP-SA-JSON", re.compile(_SA_TYPE_FIELD)),
    (
        "SEC-GITHUB-TOKEN",
        re.compile(r"\b(?:gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,})\b"),
    ),
    ("SEC-OPENAI-TOKEN", re.compile(r"\bsk-[A-Za-z0-9\-_]{20,}\b")),
    ("SEC-SLACK-TOKEN", re.compile(r"\bxox[baprs]-[0-9A-Za-z\-]{10,}\b")),
)

# High-entropy literal assignments for *_KEY, *_SECRET, *_TOKEN, *_PASSWORD.
_ASSIGNMENT_RE = re.compile(
    r"""(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9_]*_(?:KEY|SECRET|TOKEN|PASSWORD))\s*(?::=|=|:)\s*(?:"([^"\r\n]{16,})"|'([^'\r\n]{16,})'|([^\s"'#;,()\[\]{}]+)(?!\s*\())""",
    re.IGNORECASE,
)

# Forbidden public client-exposed VITE_* secret/key/token/password assignments in web/.
_VITE_SECRET_ENV_RE = re.compile(
    r"\bVITE_[A-Za-z0-9_]*(?:SECRET|KEY|TOKEN|PASSWORD)[A-Za-z0-9_]*\s*(?::=|=|:)",
    re.IGNORECASE,
)

# Values that are explicitly allowed placeholders / references.
_ALLOWED_VALUE_RE = re.compile(
    r"(?:gemini-api-key:latest|"
    r"^projects/[^/\s]+/secrets/|"
    r"^\$\{[^}]+\}$|"
    r"^\$[A-Za-z_][A-Za-z0-9_]*$|"
    r"^<[^>]+>$|"
    r"^https?://|"
    r"^gs://|"
    r"^\[REDACTED\]$|"
    r"^CHANGE_?ME|"
    r"^REPLACE_?|"
    r"^YOUR_|"
    r"^PLACEHOLDER|"
    r"^EXAMPLE|"
    r"^DUMMY|"
    r"^FAKE|"
    r"^SAMPLE|"
    r"^MOCK|"
    r"^TEST[_-]|"
    r"^xxx+)",
    re.IGNORECASE,
)

_DUMMY_MARKER_SUBSTRINGS: tuple[str, ...] = (
    "placeholder",
    "example",
    "changeme",
    "change_me",
    "replace_me",
    "your_key",
    "your_secret",
    "your_token",
    "dummy",
    "redacted",
    "gemini-api-key:latest",
)

FORBIDDEN_FILENAME_PATTERNS: tuple[str, ...] = (
    "*.pem",
    "*.key",
    "*.jks",
    "*.keystore",
    "*.p12",
    "*.pfx",
    "google-services.json",
    "*service-account*.json",
    "*credentials*.json",
    "client_secret*.json",
)

AD_ID_PERMISSION = "com.google.android.gms.permission.AD_ID"
_XML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
_XML_TAG_RE = re.compile(r"<[^>]+>", re.DOTALL)
_TOOLS_NODE_REMOVE_RE = re.compile(r"""\btools:node\s*=\s*["']remove["']""")

HIGH_ENTROPY_THRESHOLD = 3.5
HIGH_ENTROPY_MIN_LEN = 20


@dataclass(frozen=True, order=True)
class Finding:
    path: str
    line: int
    rule_id: str

    def format(self) -> str:
        return f"{self.path}:{self.line} {self.rule_id}"


def _shannon_entropy(value: str) -> float:
    if not value:
        return 0.0
    counts = Counter(value)
    length = len(value)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


def _has_mixed_charset(value: str) -> bool:
    categories = 0
    if any(ch.islower() for ch in value):
        categories += 1
    if any(ch.isupper() for ch in value):
        categories += 1
    if any(ch.isdigit() for ch in value):
        categories += 1
    if any(not ch.isalnum() for ch in value):
        categories += 1
    return categories >= 2


def _is_forbidden_filename(rel_path: str) -> bool:
    name = Path(rel_path).name
    lower_name = name.lower()
    if lower_name == ".env.example":
        return False
    if lower_name == ".env" or lower_name.startswith(".env.") or lower_name.endswith(".env"):
        return True
    for pattern in FORBIDDEN_FILENAME_PATTERNS:
        if fnmatch.fnmatch(lower_name, pattern.lower()):
            return True
    return False


def _is_allowed_assignment_value(value: str, basename: str) -> bool:
    if basename.lower() == ".env.example":
        return True
    stripped = value.strip()
    if len(stripped) < HIGH_ENTROPY_MIN_LEN:
        return True
    if _ALLOWED_VALUE_RE.search(stripped):
        return True
    lower = stripped.lower()
    if any(marker in lower for marker in _DUMMY_MARKER_SUBSTRINGS):
        return True
    # Ignore obvious code references / attribute chains / snake_case identifiers.
    if stripped.startswith(("os.", "env.", "self.", "cls.", "cfg.", "config.", "settings.")):
        return True
    # Pure uppercase/underscore identifier (like ENV_VAR_NAME) is a key reference, not a secret.
    if re.fullmatch(r"[A-Z][A-Z0-9_]+", stripped):
        return True
    # Pure snake_case identifier (e.g. function or variable name) is not a secret literal.
    if re.fullmatch(r"_?[a-z]+(?:_[a-z]+)+", stripped):
        return True
    # Dotted config/package paths without digits.
    if re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_.]*", stripped) and "." in stripped and not any(
        ch.isdigit() for ch in stripped
    ):
        return True
    return False


def _is_binary_bytes(data: bytes) -> bool:
    return b"\x00" in data[:8192]


def _normalize_rel_path(path: Path | str, root: Path | None = None) -> str:
    if isinstance(path, str):
        return path.replace("\\", "/")
    if root is not None:
        try:
            return path.resolve().relative_to(root.resolve()).as_posix()
        except ValueError:
            pass
    return path.as_posix()


def check_android_manifest(rel_path: str, text: str) -> list[Finding]:
    """Ensure AD_ID permission is never declared without tools:node='remove'."""
    findings: list[Finding] = []
    if AD_ID_PERMISSION not in text:
        return findings

    # Blank out XML comments while preserving line numbers.
    def _blank_comment(match: re.Match[str]) -> str:
        return re.sub(r"[^\n]", " ", match.group(0))

    cleaned = _XML_COMMENT_RE.sub(_blank_comment, text)
    if AD_ID_PERMISSION not in cleaned:
        return findings

    covered_ranges: list[tuple[int, int]] = []
    for match in _XML_TAG_RE.finditer(cleaned):
        tag_text = match.group(0)
        if AD_ID_PERMISSION in tag_text:
            covered_ranges.append((match.start(), match.end()))
            if not _TOOLS_NODE_REMOVE_RE.search(tag_text):
                line_no = cleaned.count("\n", 0, match.start()) + 1
                findings.append(Finding(path=rel_path, line=line_no, rule_id="POLICY-ANDROID-AD-ID"))

    # Catch any occurrence of AD_ID outside an XML tag element as well.
    idx = 0
    while True:
        pos = cleaned.find(AD_ID_PERMISSION, idx)
        if pos == -1:
            break
        if not any(start <= pos < end for start, end in covered_ranges):
            line_no = cleaned.count("\n", 0, pos) + 1
            findings.append(Finding(path=rel_path, line=line_no, rule_id="POLICY-ANDROID-AD-ID"))
        idx = pos + len(AD_ID_PERMISSION)

    return findings


def _is_web_path(rel_path: str) -> bool:
    norm = rel_path.replace("\\", "/").lstrip("./")
    return norm.startswith("web/")


def scan_line_for_secrets(rel_path: str, line_no: int, line: str) -> list[Finding]:
    """Scan a single line for secret regexes and high-entropy credential assignments."""
    findings: list[Finding] = []
    basename = Path(rel_path).name

    if _is_web_path(rel_path) and _VITE_SECRET_ENV_RE.search(line):
        findings.append(Finding(path=rel_path, line=line_no, rule_id="POLICY-VITE-SECRET-ENV"))

    for rule_id, pattern in SECRET_PATTERNS:
        if pattern.search(line):
            findings.append(Finding(path=rel_path, line=line_no, rule_id=rule_id))

    for match in _ASSIGNMENT_RE.finditer(line):
        value = match.group(2) or match.group(3) or match.group(4) or ""
        if _is_allowed_assignment_value(value, basename):
            continue
        if _has_mixed_charset(value) and _shannon_entropy(value) >= HIGH_ENTROPY_THRESHOLD:
            findings.append(Finding(path=rel_path, line=line_no, rule_id="SEC-HIGH-ENTROPY-ASSIGN"))

    return findings


def scan_text(rel_path: str, text: str) -> list[Finding]:
    """Scan full text content of a single file path."""
    findings: list[Finding] = []
    basename = Path(rel_path).name

    if basename == "AndroidManifest.xml":
        findings.extend(check_android_manifest(rel_path, text))

    # Avoid self-flagging regex rule definitions inside check_secrets.py itself?
    # Note: rule patterns are carefully written so they do not match themselves.
    for line_no, line in enumerate(text.splitlines(), start=1):
        # Allow documented glob literal inside TRD.md and ignore files without noisy alerts.
        if basename in DOC_AND_IGNORE_FILES and "client_secret*.json" in line:
            continue
        findings.extend(scan_line_for_secrets(rel_path, line_no, line))

    return findings


def _should_skip_rel_path(rel_path: str) -> bool:
    parts = Path(rel_path).parts
    return any(part in IGNORED_DIRS for part in parts)


def _iter_repo_files(root: Path) -> Iterable[Path]:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)
        base = Path(dirpath)
        for filename in sorted(filenames):
            yield base / filename


def scan_all(root: Path) -> list[Finding]:
    findings: list[Finding] = []
    for path in _iter_repo_files(root):
        rel = _normalize_rel_path(path, root)
        if _is_forbidden_filename(rel):
            findings.append(Finding(path=rel, line=0, rule_id="POLICY-FORBIDDEN-FILENAME"))
            continue
        try:
            raw = path.read_bytes()
        except OSError:
            continue
        if _is_binary_bytes(raw):
            continue
        text = raw.decode("utf-8", errors="ignore")
        findings.extend(scan_text(rel, text))
    return sorted(set(findings))


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )


def scan_staged(root: Path) -> list[Finding]:
    findings: list[Finding] = []
    res = _run_git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], root)
    if res.returncode != 0:
        sys.stderr.write("error: unable to inspect staged files via git\n")
        return [Finding(path=".git", line=0, rule_id="TOOL-GIT-ERROR")]

    paths = [p.decode("utf-8", errors="replace") for p in res.stdout.split(b"\x00") if p]
    for rel in paths:
        norm = _normalize_rel_path(rel)
        if _should_skip_rel_path(norm):
            continue
        if _is_forbidden_filename(norm):
            findings.append(Finding(path=norm, line=0, rule_id="POLICY-FORBIDDEN-FILENAME"))
            continue
        blob = _run_git(["show", f":{norm}"], root)
        if blob.returncode != 0:
            continue
        if _is_binary_bytes(blob.stdout):
            continue
        text = blob.stdout.decode("utf-8", errors="ignore")
        findings.extend(scan_text(norm, text))
    return sorted(set(findings))


def _resolve_unpushed_range(root: Path) -> str | None:
    head = _run_git(["rev-parse", "--verify", "HEAD"], root)
    if head.returncode != 0:
        return None
    upstream = _run_git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], root)
    if upstream.returncode == 0:
        ref = upstream.stdout.decode("utf-8", errors="ignore").strip()
        if ref:
            return f"{ref}..HEAD"
    return "HEAD"


def scan_commits(root: Path) -> list[Finding]:
    findings: list[Finding] = []
    rev_range = _resolve_unpushed_range(root)
    if rev_range is None:
        return findings

    if ".." in rev_range:
        log_args = ["log", rev_range, "-p", "--no-color", "--diff-filter=ACMR", "--unified=0"]
    else:
        log_args = ["log", "-p", "--no-color", "--diff-filter=ACMR", "--unified=0", rev_range]

    res = _run_git(log_args, root)
    if res.returncode != 0:
        sys.stderr.write("error: unable to inspect commits via git log\n")
        return [Finding(path=".git", line=0, rule_id="TOOL-GIT-ERROR")]

    current_file: str | None = None
    current_line = 0
    manifest_files_seen: set[str] = set()
    forbidden_seen: set[str] = set()

    hunk_re = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")

    for raw_line in res.stdout.decode("utf-8", errors="ignore").splitlines():
        if raw_line.startswith("diff --git "):
            current_file = None
            current_line = 0
            continue
        if raw_line.startswith("+++ b/"):
            rel = _normalize_rel_path(raw_line[6:])
            if _should_skip_rel_path(rel):
                current_file = None
                continue
            current_file = rel
            if _is_forbidden_filename(rel) and rel not in forbidden_seen:
                forbidden_seen.add(rel)
                findings.append(Finding(path=rel, line=0, rule_id="POLICY-FORBIDDEN-FILENAME"))
            if Path(rel).name == "AndroidManifest.xml":
                manifest_files_seen.add(rel)
            continue
        if raw_line.startswith("+++ /dev/null"):
            current_file = None
            continue
        if current_file is None:
            continue
        hunk = hunk_re.match(raw_line)
        if hunk:
            current_line = int(hunk.group(1))
            continue
        if raw_line.startswith("+") and not raw_line.startswith("+++"):
            content = raw_line[1:]
            basename = Path(current_file).name
            if not (basename in DOC_AND_IGNORE_FILES and "client_secret*.json" in content):
                findings.extend(scan_line_for_secrets(current_file, current_line, content))
            current_line += 1

    # Full-element check for any AndroidManifest.xml touched in the scanned commits.
    for manifest_rel in sorted(manifest_files_seen):
        manifest_path = root / manifest_rel
        if manifest_path.is_file():
            try:
                text = manifest_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            findings.extend(check_android_manifest(manifest_rel, text))

    return sorted(set(findings))


def _default_root() -> Path:
    cwd = Path.cwd()
    try:
        res = _run_git(["rev-parse", "--show-toplevel"], cwd)
        if res.returncode == 0:
            top = res.stdout.decode("utf-8", errors="ignore").strip()
            if top:
                return Path(top)
    except OSError:
        pass
    return cwd


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Mama secret & policy scanner")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--all", action="store_true", help="Scan all non-ignored files in repository.")
    mode.add_argument("--staged", action="store_true", help="Scan git staged files.")
    mode.add_argument("--commits", action="store_true", help="Scan unpushed git commits.")
    parser.add_argument(
        "--root",
        type=Path,
        default=None,
        help="Optional root directory override (defaults to git root or cwd).",
    )
    args = parser.parse_args(argv)
    root = args.root.resolve() if args.root is not None else _default_root()

    if args.all:
        findings = scan_all(root)
    elif args.staged:
        findings = scan_staged(root)
    else:
        findings = scan_commits(root)

    for finding in findings:
        print(finding.format())

    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
