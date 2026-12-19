"""Tests for secret scanning, policy gates, container hardening, and GCP infra specs."""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
SCANNER_PATH = REPO_ROOT / "scripts" / "check_secrets.py"


def _load_scanner():
    spec = importlib.util.spec_from_file_location("check_secrets", SCANNER_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _run_scanner(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCANNER_PATH), *args],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_repo_passes_secret_scanner() -> None:
    res = _run_scanner("--all")
    assert res.returncode == 0, f"Unexpected scanner findings:\n{res.stdout}\n{res.stderr}"


@pytest.mark.parametrize(
    ("rule_id", "secret_value"),
    [
        ("SEC-GOOGLE-API-KEY", "".join(["AI", "za", "Sy", "A" * 33])),
        ("SEC-GOOGLE-AQ-API-KEY", "".join(["A", "Q.", "Ab8", "X" * 44])),
        ("SEC-GOOGLE-OAUTH-TOKEN", "".join(["ya", "29.", "AbCdEf123456_xyz"])),
        ("SEC-PRIVATE-KEY-PEM", "".join(["-----BEG", "IN RSA ", "PRIVATE KEY-----"])),
        ("SEC-GCP-SA-JSON", "".join(['{"ty', 'pe": "servi', 'ce_account"}'])),
        ("SEC-GITHUB-TOKEN", "".join(["gh", "p_", "1a2B3c4D5e6F7g8H9i0J1k2L"])),
        ("SEC-GITHUB-TOKEN", "".join(["github_", "pat_", "1a2B3c4D5e6F7g8H9i0J1k2L"])),
        ("SEC-OPENAI-TOKEN", "".join(["s", "k-", "projAbCdEfGh1234567890XyZ"])),
        ("SEC-SLACK-TOKEN", "".join(["xo", "xb-", "1234567890-abcdef123456"])),
    ],
)
def test_scanner_detects_synthetic_secrets_without_leaking_value(
    tmp_path: Path, rule_id: str, secret_value: str
) -> None:
    target = tmp_path / "sample.py"
    target.write_text(f"val = {secret_value!r}\n", encoding="utf-8")

    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 1
    assert f"sample.py:1 {rule_id}" in res.stdout
    assert secret_value not in res.stdout
    assert secret_value not in res.stderr


def test_scanner_detects_high_entropy_assignment_without_leaking_value(tmp_path: Path) -> None:
    fake_entropy = "".join(["9kQ2", "mX7p", "L4vN", "8rT1", "wB6y", "Z3hJ"])
    target = tmp_path / "cfg.env.txt"
    target.write_text(f"CUSTOM_API_SECRET={fake_entropy}\n", encoding="utf-8")

    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 1
    assert "cfg.env.txt:1 SEC-HIGH-ENTROPY-ASSIGN" in res.stdout
    assert fake_entropy not in res.stdout


def test_scanner_ignores_placeholders_and_doc_globs(tmp_path: Path) -> None:
    (tmp_path / ".env.example").write_text(
        "GEMINI_API_KEY=" + "".join(["9kQ2", "mX7p", "L4vN", "8rT1", "wB6y", "Z3hJ"]) + "\n",
        encoding="utf-8",
    )
    (tmp_path / "runtime.yaml").write_text(
        "GEMINI_API_KEY: gemini-api-key:latest\n"
        "APP_TOKEN: dummy-placeholder-value-1234567890\n",
        encoding="utf-8",
    )
    for doc_name in ("TRD.md", ".gitignore", ".dockerignore", ".gcloudignore"):
        (tmp_path / doc_name).write_text("client_secret*.json\n", encoding="utf-8")

    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 0, f"False positive:\n{res.stdout}"


@pytest.mark.parametrize(
    "bad_name",
    [
        ".env",
        "dev.env",
        ".env.local",
        "server.pem",
        "private.key",
        "release.jks",
        "debug.keystore",
        "cert.p12",
        "cert.pfx",
        "google-services.json",
        "my-service-account.json",
        "app_credentials.json",
        "client_secret_12345.json",
    ],
)
def test_scanner_rejects_forbidden_filenames(tmp_path: Path, bad_name: str) -> None:
    (tmp_path / bad_name).write_text("safe text\n", encoding="utf-8")
    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 1
    assert f"{bad_name}:0 POLICY-FORBIDDEN-FILENAME" in res.stdout


def test_scanner_rejects_ad_id_without_tools_remove(tmp_path: Path) -> None:
    manifest = tmp_path / "AndroidManifest.xml"
    manifest.write_text(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '          xmlns:tools="http://schemas.android.com/tools">\n'
        '    <uses-permission android:name="com.google.android.gms.permission.AD_ID" />\n'
        '    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />\n'
        "</manifest>\n",
        encoding="utf-8",
    )
    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 1
    assert "AndroidManifest.xml:3 POLICY-ANDROID-AD-ID" in res.stdout


def test_scanner_allows_ad_id_with_tools_remove_same_element(tmp_path: Path) -> None:
    manifest = tmp_path / "AndroidManifest.xml"
    manifest.write_text(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '          xmlns:tools="http://schemas.android.com/tools">\n'
        "    <uses-permission\n"
        '        android:name="com.google.android.gms.permission.AD_ID"\n'
        '        tools:node="remove" />\n'
        "</manifest>\n",
        encoding="utf-8",
    )
    res = _run_scanner("--all", "--root", str(tmp_path))
    assert res.returncode == 0, f"Unexpected findings:\n{res.stdout}"


def test_dockerfile_hardening_and_catalog_copy() -> None:
    dockerfile = (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")
    from_lines = [ln.strip() for ln in dockerfile.splitlines() if ln.strip().upper().startswith("FROM ")]
    assert len(from_lines) >= 2, "Dockerfile must be multi-stage"
    assert "python:3.12-slim" in dockerfile
    assert "10001" in dockerfile
    assert re.search(r"^USER\s+appuser\s*$", dockerfile, re.MULTILINE)
    assert "COPY --chown=appuser:appuser src/ ./src/" in dockerfile
    assert "COPY --chown=appuser:appuser catalog/ ./catalog/" in dockerfile
    assert "EXPOSE 8080" in dockerfile
    assert (
        'CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1", "--log-level", "info"]'
        in dockerfile
    )
    assert not re.search(r"^ARG\s+.*(KEY|SECRET|TOKEN|PASSWORD)", dockerfile, re.MULTILINE | re.IGNORECASE)
    assert not re.search(r"^ENV\s+.*(KEY|SECRET|TOKEN|PASSWORD)", dockerfile, re.MULTILINE | re.IGNORECASE)
    assert (REPO_ROOT / "catalog" / ".gitkeep").is_file()

    dockerignore_lines = [
        ln.strip()
        for ln in (REPO_ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
        if ln.strip() and not ln.strip().startswith("#")
    ]
    assert not any(ln.rstrip("/") == "catalog" for ln in dockerignore_lines)


def test_cloudbuild_step0_gate_before_docker_build() -> None:
    text = (REPO_ROOT / "cloudbuild.yaml").read_text(encoding="utf-8")
    step0_pos = text.index("python:3.12-slim")
    scan_pos = text.index("scripts/check_secrets.py --all")
    pytest_pos = text.index("uv run pytest -q")
    docker_pos = text.index("gcr.io/cloud-builders/docker")
    assert step0_pos < scan_pos < docker_pos
    assert step0_pos < pytest_pos < docker_pos
    assert "--platform=linux/amd64" in text
    assert "--build-arg" not in text
    assert "_TAG: latest" in text
    assert "COMMIT_SHA" not in text
    assert "gcloud run deploy" not in text


def test_api_gateway_openapi_omits_internal_and_a2a_routes() -> None:
    text = (REPO_ROOT / "infra" / "api-gateway-openapi.yaml").read_text(encoding="utf-8")
    assert 'swagger: "2.0"' in text
    assert "x-google-issuer:" in text
    assert "securetoken.google.com/" in text
    assert "/v1/" in text

    # Parse path keys under `paths:` without needing third-party YAML deps.
    in_paths = False
    path_keys: list[str] = []
    for line in text.splitlines():
        if line.strip() == "paths:":
            in_paths = True
            continue
        if in_paths:
            if line and not line.startswith(" ") and not line.startswith("#"):
                break
            m = re.match(r"^  (/[^:\s]+):\s*$", line)
            if m:
                path_keys.append(m.group(1))

    assert len(path_keys) >= 5
    assert all(p.startswith("/v1/") for p in path_keys), f"Unexpected gateway routes: {path_keys}"
    assert not any(p.startswith("/internal/builder") for p in path_keys)
    assert not any(p.startswith("/a2a") for p in path_keys)


def test_supporting_infra_files_exist_and_conform() -> None:
    lifecycle = json.loads((REPO_ROOT / "infra" / "gcs-quarantine-lifecycle.json").read_text(encoding="utf-8"))
    rule = lifecycle["rule"][0]
    assert rule["action"]["type"] == "Delete"
    assert rule["condition"]["age"] == 1
    assert "uploads-quarantine/" in rule["condition"]["matchesPrefix"]

    armor = (REPO_ROOT / "infra" / "cloud-armor-policy.yaml").read_text(encoding="utf-8")
    assert "count: 60" in armor
    assert "count: 10" in armor
    assert "/v1/auth/" in armor
    assert "evaluatePreconfiguredExpr" in armor
    assert "content-length" in armor

    for script_name in ("deploy_asia_south1.ps1", "deploy_asia_south1.sh"):
        script = (REPO_ROOT / "infra" / script_name).read_text(encoding="utf-8")
        assert "mama-api" in script
        assert "mama-curriculum-worker" in script
        assert "mama-parent-agent" in script
        assert "internal" in script
        assert "--no-allow-unauthenticated" in script
        assert "--execution-environment=gen2" in script
        assert "--max-instances=10" in script
        assert "GEMINI_API_KEY=" in script and "gemini-api-key" in script
        assert "mama-gateway-invoker" in script
        assert "sha256:" in script
        assert "secretmanager.secrets.add-iam-policy-binding" in script

    for hook in (".githooks/pre-commit", ".githooks/pre-push"):
        assert (REPO_ROOT / hook).is_file()
    workflow = (REPO_ROOT / ".github" / "workflows" / "secret-scan.yml").read_text(encoding="utf-8")
    assert "gitleaks/gitleaks-action@v2" in workflow
    assert "scripts/check_secrets.py --all" in workflow
    assert "uv run pytest -q" in workflow


def test_scanner_module_handles_empty_input() -> None:
    mod = _load_scanner()
    assert mod.scan_text("empty.txt", "") == []


def test_observability_redacts_synthetic_aq_key() -> None:
    import logging
    from src.observability import PiiRedactingJsonFormatter, scrub_text

    fake_aq_key = "".join(["A", "Q.", "Ab8", "X" * 44])
    assert fake_aq_key not in scrub_text(f"leak test key={fake_aq_key}")
    assert "[REDACTED]" in scrub_text(f"leak test key={fake_aq_key}")

    formatter = PiiRedactingJsonFormatter()
    record = logging.LogRecord(
        name="mama.test",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg=f"header value {fake_aq_key}",
        args=(),
        exc_info=None,
    )
    rendered = formatter.format(record)
    assert fake_aq_key not in rendered
    assert "[REDACTED]" in rendered
