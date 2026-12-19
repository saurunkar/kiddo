"""HMAC-SHA256 `__Host-` HttpOnly session/elevation cookies and CSRF protection."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, Request, Response

from src.config import get_config
from src.quotas.metrics import record_auth_anomaly

logger = logging.getLogger("mama.auth.cookies")

HOST_SESSION_COOKIE = "__Host-mama_session"
DEV_SESSION_COOKIE = "mama_session"

HOST_ELEVATED_COOKIE = "__Host-mama_elevated"
DEV_ELEVATED_COOKIE = "mama_elevated"

CSRF_HEADER_NAME = "X-Mama-CSRF"
SESSION_COOKIE_TTL_SEC = 86_400
ELEVATED_COOKIE_TTL_SEC = 900

_MUTATING_METHODS: frozenset[str] = frozenset({"POST", "PUT", "PATCH", "DELETE"})
_ALLOWED_FETCH_SITES: frozenset[str] = frozenset({"same-origin", "none"})
_COOKIE_VERSION = "v1"
_TEST_COOKIE_SEED = b"mama-educator-test-cookie-hmac-key-v1"

_secret_lock = threading.Lock()
_ephemeral_cookie_secret: bytes | None = None


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def _resolve_cookie_secret() -> bytes:
    """Resolve HMAC-SHA256 signing secret from MAMA_COOKIE_SECRET or safe fallback."""
    global _ephemeral_cookie_secret

    cfg = get_config()
    configured = cfg.cookie_secret.strip()
    if configured:
        return configured.encode("utf-8")

    env = cfg.env.strip().lower()
    if env == "test":
        return hashlib.sha256(_TEST_COOKIE_SEED).digest()

    with _secret_lock:
        if _ephemeral_cookie_secret is None:
            _ephemeral_cookie_secret = secrets.token_bytes(32)
            logger.warning("cookie_secret_ephemeral_fallback env=%s", env)
        return _ephemeral_cookie_secret


def reset_cookie_secret_for_tests() -> None:
    """Reset the cached ephemeral cookie secret between test runs."""
    global _ephemeral_cookie_secret
    with _secret_lock:
        _ephemeral_cookie_secret = None


def is_https_request(request: Request) -> bool:
    """Return True when the request arrived over HTTPS directly or via reverse proxy."""
    if request.url.scheme.lower() == "https":
        return True
    forwarded_proto = request.headers.get("X-Forwarded-Proto", "")
    if forwarded_proto:
        return any(part.strip().lower() == "https" for part in forwarded_proto.split(","))
    return False


def session_cookie_name(request: Request) -> str:
    return HOST_SESSION_COOKIE if is_https_request(request) else DEV_SESSION_COOKIE


def elevated_cookie_name(request: Request) -> str:
    return HOST_ELEVATED_COOKIE if is_https_request(request) else DEV_ELEVATED_COOKIE


def sign_cookie_payload(
    payload: dict[str, Any],
    *,
    secret: bytes | None = None,
) -> str:
    """Sign a JSON cookie payload with HMAC-SHA256."""
    key = secret if secret is not None else _resolve_cookie_secret()
    body_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{_COOKIE_VERSION}.{body_b64}".encode("ascii")
    sig_b64 = _b64url_encode(hmac.new(key, signing_input, hashlib.sha256).digest())
    return f"{_COOKIE_VERSION}.{body_b64}.{sig_b64}"


def verify_cookie_payload(
    raw_value: str | None,
    *,
    expected_type: str,
    now_ts: float | None = None,
    secret: bytes | None = None,
) -> dict[str, Any] | None:
    """Verify HMAC-SHA256 cookie signature, payload type, and expiration timestamp."""
    if not raw_value or not isinstance(raw_value, str):
        return None
    parts = raw_value.strip().split(".")
    if len(parts) != 3 or parts[0] != _COOKIE_VERSION:
        return None

    ver, body_b64, sig_b64 = parts
    key = secret if secret is not None else _resolve_cookie_secret()
    signing_input = f"{ver}.{body_b64}".encode("ascii")
    expected_sig = hmac.new(key, signing_input, hashlib.sha256).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        claims = json.loads(_b64url_decode(body_b64).decode("utf-8"))
    except Exception:
        return None

    if not isinstance(claims, dict) or claims.get("typ") != expected_type:
        return None

    exp = claims.get("exp")
    now = time.time() if now_ts is None else now_ts
    if not isinstance(exp, (int, float)) or now >= float(exp):
        return None

    return claims


def derive_csrf_token(
    family_id: str,
    session_id: str,
    *,
    secret: bytes | None = None,
) -> str:
    """Derive a deterministic per-session CSRF token using HMAC-SHA256."""
    key = secret if secret is not None else _resolve_cookie_secret()
    msg = f"csrf:v1:{family_id}:{session_id}".encode("utf-8")
    return _b64url_encode(hmac.new(key, msg, hashlib.sha256).digest())


def extract_raw_session_cookie(request: Request) -> str | None:
    """Extract session cookie (`__Host-mama_session` strictly on HTTPS; fallback on HTTP)."""
    if is_https_request(request):
        val = request.cookies.get(HOST_SESSION_COOKIE)
        return val.strip() if val and val.strip() else None
    val = request.cookies.get(HOST_SESSION_COOKIE) or request.cookies.get(DEV_SESSION_COOKIE)
    return val.strip() if val and val.strip() else None


def extract_raw_elevated_cookie(request: Request) -> str | None:
    """Extract 15m TOTP elevation cookie (`__Host-mama_elevated` on HTTPS; fallback on HTTP)."""
    if is_https_request(request):
        val = request.cookies.get(HOST_ELEVATED_COOKIE)
        return val.strip() if val and val.strip() else None
    val = request.cookies.get(HOST_ELEVATED_COOKIE) or request.cookies.get(DEV_ELEVATED_COOKIE)
    return val.strip() if val and val.strip() else None


def set_session_cookie(
    request: Request,
    response: Response,
    *,
    family_id: str,
    session_id: str,
    email_masked: str,
    provider: str = "google.com",
    issued_at: datetime | None = None,
    ttl_sec: int = SESSION_COOKIE_TTL_SEC,
) -> str:
    """Mint and attach the HttpOnly SameSite=Strict parent session cookie."""
    now_dt = issued_at or datetime.now(timezone.utc)
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=timezone.utc)
    iat = int(now_dt.timestamp())
    exp = iat + max(1, int(ttl_sec))
    token = sign_cookie_payload(
        {
            "typ": "session",
            "family_id": family_id,
            "sid": session_id,
            "email_masked": email_masked,
            "provider": provider,
            "iat": iat,
            "exp": exp,
        }
    )
    https = is_https_request(request)
    name = HOST_SESSION_COOKIE if https else DEV_SESSION_COOKIE
    response.set_cookie(
        key=name,
        value=token,
        max_age=max(1, int(ttl_sec)),
        path="/",
        domain=None,
        secure=https,
        httponly=True,
        samesite="strict",
    )
    return token


def set_elevated_cookie(
    request: Request,
    response: Response,
    *,
    family_id: str,
    session_id: str,
    now_utc: datetime | None = None,
    elevated_until: datetime | None = None,
) -> str:
    """Mint and attach the 15-minute HttpOnly SameSite=Strict TOTP elevation cookie."""
    now_dt = now_utc or datetime.now(timezone.utc)
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=timezone.utc)
    until_dt = elevated_until or (now_dt + timedelta(seconds=ELEVATED_COOKIE_TTL_SEC))
    if until_dt.tzinfo is None:
        until_dt = until_dt.replace(tzinfo=timezone.utc)

    iat = int(now_dt.timestamp())
    exp = int(until_dt.timestamp())
    max_age = max(1, exp - iat)
    token = sign_cookie_payload(
        {
            "typ": "elevated",
            "family_id": family_id,
            "sid": session_id,
            "iat": iat,
            "exp": exp,
        }
    )
    https = is_https_request(request)
    name = HOST_ELEVATED_COOKIE if https else DEV_ELEVATED_COOKIE
    response.set_cookie(
        key=name,
        value=token,
        max_age=max_age,
        path="/",
        domain=None,
        secure=https,
        httponly=True,
        samesite="strict",
    )
    return token


def clear_elevated_cookie(request: Request, response: Response) -> None:
    """Expire the 15-minute TOTP elevation cookie on response."""
    https = is_https_request(request)
    name = HOST_ELEVATED_COOKIE if https else DEV_ELEVATED_COOKIE
    response.set_cookie(
        key=name,
        value="",
        max_age=0,
        expires=0,
        path="/",
        domain=None,
        secure=https,
        httponly=True,
        samesite="strict",
    )


def clear_auth_cookies(request: Request, response: Response) -> None:
    """Expire both session and TOTP-elevation cookies on response."""
    https = is_https_request(request)
    sess_name = HOST_SESSION_COOKIE if https else DEV_SESSION_COOKIE
    response.set_cookie(
        key=sess_name,
        value="",
        max_age=0,
        expires=0,
        path="/",
        domain=None,
        secure=https,
        httponly=True,
        samesite="strict",
    )
    clear_elevated_cookie(request, response)


def enforce_fetch_site_guard(request: Request) -> None:
    """Reject cross-site browser requests when Sec-Fetch-Site is present."""
    sec_fetch_site = request.headers.get("Sec-Fetch-Site", "").strip().lower()
    if sec_fetch_site and sec_fetch_site not in _ALLOWED_FETCH_SITES:
        record_auth_anomaly("csrf_sec_fetch_site_rejected")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "CSRF_FORBIDDEN",
                "message": "Cross-site request blocked by Sec-Fetch-Site policy",
            },
        )


def enforce_cookie_csrf(
    request: Request,
    *,
    family_id: str,
    session_id: str,
) -> None:
    """Enforce Sec-Fetch-Site + X-Mama-CSRF double-check on mutating cookie-authed calls."""
    if request.method.upper() not in _MUTATING_METHODS:
        return

    enforce_fetch_site_guard(request)

    provided_csrf = request.headers.get(CSRF_HEADER_NAME, "").strip()
    expected_csrf = derive_csrf_token(family_id, session_id)
    if not provided_csrf or not hmac.compare_digest(expected_csrf, provided_csrf):
        record_auth_anomaly("csrf_token_mismatch")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "CSRF_TOKEN_INVALID",
                "message": "Missing or invalid X-Mama-CSRF header",
            },
        )
