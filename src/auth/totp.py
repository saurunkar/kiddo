"""Pure-stdlib RFC 6238 TOTP and PBKDF2-SHA256 backup-code helpers."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

DEFAULT_STEP_SECONDS = 30
DEFAULT_DIGITS = 6
_PBKDF2_ITERATIONS = 210_000
_BACKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def mask_email(email: str) -> str:
    """Return a privacy-masked representation of an email address."""
    cleaned = (email or "").strip()
    if "@" not in cleaned:
        return "parent"
    local, domain = cleaned.split("@", 1)
    local_masked = f"{local[0]}***" if local else "***"
    if "." in domain:
        host, tld = domain.rsplit(".", 1)
        host_masked = f"{host[0]}***" if host else "***"
        return f"{local_masked}@{host_masked}.{tld}"
    return f"{local_masked}@{domain[:1]}***" if domain else f"{local_masked}@***"


def generate_base32_secret(num_bytes: int = 20) -> str:
    """Generate a CSPRNG Base32-encoded TOTP secret (unpadded, uppercase)."""
    if num_bytes < 16:
        raise ValueError("TOTP secret must be at least 16 bytes (128 bits)")
    return base64.b32encode(secrets.token_bytes(num_bytes)).decode("ascii").rstrip("=")


def _decode_base32_secret(secret: str) -> bytes:
    normalized = secret.strip().replace(" ", "").upper()
    if not normalized:
        raise ValueError("TOTP secret cannot be empty")
    padding = "=" * ((8 - len(normalized) % 8) % 8)
    return base64.b32decode(normalized + padding, casefold=True)


def _hotp_for_step(key: bytes, step: int, digits: int = DEFAULT_DIGITS) -> str:
    counter = struct.pack(">Q", step)
    digest = hmac.new(key, counter, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (
        ((digest[offset] & 0x7F) << 24)
        | ((digest[offset + 1] & 0xFF) << 16)
        | ((digest[offset + 2] & 0xFF) << 8)
        | (digest[offset + 3] & 0xFF)
    )
    modulus = 10**digits
    return str(code_int % modulus).zfill(digits)


def generate_totp_code(
    secret: str,
    timestamp: float | int | None = None,
    *,
    step_seconds: int = DEFAULT_STEP_SECONDS,
    digits: int = DEFAULT_DIGITS,
) -> str:
    """Compute the RFC 6238 HMAC-SHA1 TOTP code for the given Unix timestamp."""
    ts = time.time() if timestamp is None else float(timestamp)
    step = int(ts // step_seconds)
    key = _decode_base32_secret(secret)
    return _hotp_for_step(key, step, digits=digits)


def verify_totp_code(
    secret: str,
    code: str,
    now_ts: float | int | None = None,
    *,
    valid_window: int = 1,
    step_seconds: int = DEFAULT_STEP_SECONDS,
    digits: int = DEFAULT_DIGITS,
) -> tuple[bool, int | None]:
    """Verify a TOTP code within ±valid_window steps, returning (ok, matched_step)."""
    normalized = code.strip().replace(" ", "")
    if len(normalized) != digits or not normalized.isdigit():
        return False, None

    ts = time.time() if now_ts is None else float(now_ts)
    current_step = int(ts // step_seconds)
    key = _decode_base32_secret(secret)

    # Check exact step first, then symmetric drift offsets.
    offsets = [0]
    for delta in range(1, valid_window + 1):
        offsets.extend((-delta, delta))

    for offset in offsets:
        step = current_step + offset
        if step < 0:
            continue
        expected = _hotp_for_step(key, step, digits=digits)
        if hmac.compare_digest(expected, normalized):
            return True, step
    return False, None


def build_otpauth_uri(
    secret: str,
    masked_email: str,
    *,
    issuer: str = "Mama",
) -> str:
    """Build a standard RFC-compatible otpauth:// URI for Google Authenticator."""
    safe_label = quote(masked_email, safe="@*._+-")
    safe_issuer = quote(issuer, safe="")
    clean_secret = secret.strip().replace(" ", "").upper()
    return (
        f"otpauth://totp/{safe_issuer}:{safe_label}"
        f"?secret={clean_secret}&issuer={safe_issuer}"
        f"&algorithm=SHA1&digits={DEFAULT_DIGITS}&period={DEFAULT_STEP_SECONDS}"
    )


def generate_backup_codes(count: int = 8) -> list[str]:
    """Generate human-readable single-use recovery backup codes."""
    codes: list[str] = []
    for _ in range(count):
        left = "".join(secrets.choice(_BACKUP_ALPHABET) for _ in range(4))
        right = "".join(secrets.choice(_BACKUP_ALPHABET) for _ in range(4))
        codes.append(f"{left}-{right}")
    return codes


def _normalize_backup_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def hash_backup_code(code: str, *, iterations: int = _PBKDF2_ITERATIONS) -> str:
    """Hash a single-use backup code using salted PBKDF2-SHA256."""
    normalized = _normalize_backup_code(code)
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", normalized.encode("utf-8"), salt, iterations)
    salt_b64 = base64.urlsafe_b64encode(salt).decode("ascii")
    dk_b64 = base64.urlsafe_b64encode(derived).decode("ascii")
    return f"pbkdf2_sha256${iterations}${salt_b64}${dk_b64}"


def verify_backup_code(code: str, hashed: str) -> bool:
    """Verify a candidate backup code against a PBKDF2-SHA256 hash in constant time."""
    parts = hashed.split("$")
    if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
        return False
    try:
        iterations = int(parts[1])
        salt = base64.urlsafe_b64decode(parts[2].encode("ascii"))
        expected = base64.urlsafe_b64decode(parts[3].encode("ascii"))
    except Exception:
        return False
    normalized = _normalize_backup_code(code)
    actual = hashlib.pbkdf2_hmac("sha256", normalized.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)
