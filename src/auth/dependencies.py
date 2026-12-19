"""FastAPI auth dependencies enforcing strict Two-Plane IAM separation."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, HTTPException, Request, Response

from src.auth.cookies import (
    enforce_cookie_csrf,
    extract_raw_elevated_cookie,
    extract_raw_session_cookie,
    verify_cookie_payload,
)
from src.auth.totp import mask_email
from src.config import AppConfig, get_config
from src.contracts.models import AccountStatus, ParentAuthSessionV1, TotpEnrollmentV1, TotpStatus
from src.quotas.metrics import record_auth_anomaly
from src.storage.repository import get_storage


@dataclass(frozen=True)
class ParentPrincipal:
    """Authenticated Plane B parent identity scoped to a single family tenant."""

    family_id: str
    email_masked: str
    session_id: str
    provider: str
    issued_at: datetime


@dataclass(frozen=True)
class BuilderPrincipal:
    """Authenticated Plane A GCP IAM builder/admin identity."""

    email: str
    subject: str


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def set_server_time_header(response: Response, now_utc: datetime | None = None) -> datetime:
    """Attach authoritative X-Server-Time-UTC header to responses."""
    now = now_utc or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    response.headers["X-Server-Time-UTC"] = now.isoformat().replace("+00:00", "Z")
    return now


def create_test_parent_token(
    *,
    family_id: str,
    email: str = "parent@example.com",
    session_id: str = "sess-default",
    provider: str = "google.com",
    issued_at: int | None = None,
    expires_in_sec: int = 3600,
    secret: str | None = None,
) -> str:
    """Mint an HMAC-SHA256 JWT strictly for MAMA_ENV=test automated tests."""
    if os.getenv("MAMA_ENV", "prod").strip().lower() != "test":
        raise RuntimeError("create_test_parent_token is only permitted when MAMA_ENV=test")
    signing_secret = secret or os.getenv("MAMA_TEST_JWT_SECRET", "")
    if not signing_secret:
        raise ValueError("MAMA_TEST_JWT_SECRET must be set to mint test parent tokens")

    iat = int(time.time()) if issued_at is None else int(issued_at)
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": family_id,
        "family_id": family_id,
        "email": email,
        "sid": session_id,
        "provider": provider,
        "plane": "parent",
        "iat": iat,
        "exp": iat + expires_in_sec,
    }
    h_seg = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_seg = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_seg}.{p_seg}".encode("ascii")
    sig = hmac.new(signing_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_seg}.{p_seg}.{_b64url_encode(sig)}"


def _verify_test_parent_jwt(token: str) -> dict[str, Any] | None:
    """Verify an HMAC test JWT strictly when MAMA_ENV == 'test'."""
    if os.getenv("MAMA_ENV", "prod").strip().lower() != "test":
        return None
    secret = os.getenv("MAMA_TEST_JWT_SECRET", "")
    if not secret:
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    h_seg, p_seg, s_seg = parts
    try:
        header = json.loads(_b64url_decode(h_seg))
        if header.get("alg") != "HS256":
            return None
        signing_input = f"{h_seg}.{p_seg}".encode("ascii")
        expected_sig = hmac.new(
            secret.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        actual_sig = _b64url_decode(s_seg)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        claims = json.loads(_b64url_decode(p_seg))
    except Exception:
        return None

    exp = claims.get("exp")
    if isinstance(exp, (int, float)) and time.time() >= float(exp):
        raise HTTPException(
            status_code=401,
            detail={"code": "TOKEN_EXPIRED", "message": "Parent token has expired"},
        )
    return claims


def _verify_google_oidc_token(token: str, audience: str | None) -> dict[str, Any]:
    """Verify a Google / Identity Platform OIDC ID token using google-auth."""
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    req = google_requests.Request()
    if audience:
        return dict(id_token.verify_oauth2_token(token, req, audience=audience))
    return dict(id_token.verify_oauth2_token(token, req))


def _parse_bearer_value(raw_header: str) -> str | None:
    if not raw_header:
        return None
    parts = raw_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=401,
            detail={"code": "MALFORMED_AUTH_HEADER", "message": "Expected Bearer token"},
        )
    return parts[1].strip()


def _extract_bearer_token(request: Request) -> str | None:
    forwarded = request.headers.get("X-Forwarded-Authorization", "")
    if forwarded:
        return _parse_bearer_value(forwarded)
    return _parse_bearer_value(request.headers.get("Authorization", ""))


def assert_family_access(principal: ParentPrincipal, family_id: str) -> None:
    """Strictly enforce per-family tenant isolation."""
    if principal.family_id != family_id:
        record_auth_anomaly("tenant_isolation_violation")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TENANT_ISOLATION_VIOLATION",
                "message": "Forbidden cross-family access",
            },
        )


def _parse_iso_utc(raw: str | datetime) -> datetime:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo is not None else raw.replace(tzinfo=timezone.utc)
    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _validate_family_and_session_state(
    config: AppConfig,
    *,
    family_id: str,
    session_id: str,
    issued_at: datetime,
) -> None:
    storage = get_storage(config)
    family_doc = storage.get_family(family_id)
    if family_doc and family_doc.get("account_status") != AccountStatus.ACTIVE.value:
        record_auth_anomaly("suspended_account_access")
        raise HTTPException(
            status_code=403,
            detail={"code": "ACCOUNT_SUSPENDED", "message": "Family account is suspended"},
        )

    # Family-level revocation watermark
    revocation_doc = storage.get_global_state(f"tokens_valid_after:{family_id}")
    if revocation_doc and revocation_doc.get("tokens_valid_after"):
        valid_after = _parse_iso_utc(revocation_doc["tokens_valid_after"])
        if issued_at < valid_after:
            record_auth_anomaly("revoked_token_used")
            raise HTTPException(
                status_code=401,
                detail={"code": "TOKEN_REVOKED", "message": "Session has been revoked"},
            )

    session_doc = storage.get_parent_session(family_id, session_id)
    if session_doc is not None:
        session = ParentAuthSessionV1.model_validate(session_doc)
        if session.account_status != AccountStatus.ACTIVE:
            record_auth_anomaly("suspended_account_access")
            raise HTTPException(
                status_code=403,
                detail={"code": "ACCOUNT_SUSPENDED", "message": "Family account is suspended"},
            )
        if session.revoked_at is not None or issued_at < _parse_iso_utc(session.tokens_valid_after):
            record_auth_anomaly("revoked_token_used")
            raise HTTPException(
                status_code=401,
                detail={"code": "SESSION_REVOKED", "message": "Parent session is revoked"},
            )


def get_parent_principal(request: Request, response: Response) -> ParentPrincipal:
    """Verify Plane B Parent session cookie (with CSRF) or Bearer token."""
    set_server_time_header(response)
    config = get_config()

    # Check explicit X-Forwarded-Authorization first (client Bearer behind API Gateway),
    # then __Host-mama_session / mama_session cookie BEFORE Authorization so ESPv2's
    # backend service-account OIDC token never shadows browser cookie authentication.
    forwarded_bearer = _parse_bearer_value(request.headers.get("X-Forwarded-Authorization", ""))
    raw_session_cookie = extract_raw_session_cookie(request)

    if forwarded_bearer is None and raw_session_cookie is not None:
        cookie_claims = verify_cookie_payload(raw_session_cookie, expected_type="session")
        if cookie_claims is None:
            record_auth_anomaly("invalid_session_cookie")
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_SESSION_COOKIE",
                    "message": "Invalid or expired parent session cookie",
                },
            )
        family_id = str(cookie_claims.get("family_id") or "").strip()
        session_id = str(cookie_claims.get("sid") or "").strip()
        if not family_id or not session_id:
            record_auth_anomaly("invalid_session_cookie")
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_SESSION_COOKIE",
                    "message": "Malformed parent session cookie",
                },
            )

        enforce_cookie_csrf(request, family_id=family_id, session_id=session_id)
        request.state.auth_via_cookie = True

        iat_val = cookie_claims.get("iat")
        issued_at = (
            datetime.fromtimestamp(float(iat_val), tz=timezone.utc)
            if isinstance(iat_val, (int, float))
            else datetime.now(timezone.utc)
        )
        email_masked = str(cookie_claims.get("email_masked") or "***")
        provider = str(cookie_claims.get("provider") or "google.com")

        _validate_family_and_session_state(
            config,
            family_id=family_id,
            session_id=session_id,
            issued_at=issued_at,
        )
        return ParentPrincipal(
            family_id=family_id,
            email_masked=email_masked,
            session_id=session_id,
            provider=provider,
            issued_at=issued_at,
        )

    token = forwarded_bearer if forwarded_bearer is not None else _extract_bearer_token(request)
    if token is None:
        raise HTTPException(
            status_code=401,
            detail={"code": "MISSING_AUTH_TOKEN", "message": "Bearer token or session cookie required"},
        )
    request.state.auth_via_cookie = False

    claims: dict[str, Any] | None = None

    if config.env.lower() == "test":
        claims = _verify_test_parent_jwt(token)

    if claims is None:
        if not config.web_client_id:
            record_auth_anomaly("invalid_parent_token")
            raise HTTPException(
                status_code=401,
                detail={"code": "INVALID_PARENT_TOKEN", "message": "Invalid parent token"},
            )
        try:
            claims = _verify_google_oidc_token(token, audience=config.web_client_id)
        except Exception:
            record_auth_anomaly("invalid_parent_token")
            raise HTTPException(
                status_code=401,
                detail={"code": "INVALID_PARENT_TOKEN", "message": "Invalid parent token"},
            ) from None

    # Never accept a builder-plane token on parent routes
    if str(claims.get("plane", "")).lower() == "builder" or str(
        claims.get("role", "")
    ).lower() == "builder":
        record_auth_anomaly("plane_confusion")
        raise HTTPException(
            status_code=403,
            detail={"code": "WRONG_AUTH_PLANE", "message": "Builder token rejected on parent plane"},
        )

    family_id = str(claims.get("family_id") or claims.get("sub") or "").strip()
    if not family_id:
        raise HTTPException(
            status_code=401,
            detail={"code": "INVALID_PARENT_TOKEN", "message": "Missing subject/family_id"},
        )

    session_id = str(claims.get("sid") or claims.get("jti") or "default").strip()
    provider = str(claims.get("provider") or claims.get("firebase", {}).get("sign_in_provider") or "google.com")
    iat_raw = claims.get("iat")
    issued_at = (
        datetime.fromtimestamp(float(iat_raw), tz=timezone.utc)
        if isinstance(iat_raw, (int, float))
        else datetime.now(timezone.utc)
    )
    email_masked = mask_email(str(claims.get("email", "")))

    _validate_family_and_session_state(
        config,
        family_id=family_id,
        session_id=session_id,
        issued_at=issued_at,
    )

    return ParentPrincipal(
        family_id=family_id,
        email_masked=email_masked,
        session_id=session_id,
        provider=provider,
        issued_at=issued_at,
    )


def is_session_totp_elevated(
    request: Request,
    principal: ParentPrincipal,
    *,
    now_utc: datetime | None = None,
) -> bool:
    """Return True if the parent's session is currently inside an active 15m TOTP window."""
    now = now_utc or datetime.now(timezone.utc)
    storage = get_storage()
    session_doc = storage.get_parent_session(principal.family_id, principal.session_id)
    if session_doc is None:
        return False
    session = ParentAuthSessionV1.model_validate(session_doc)
    if (
        session.revoked_at is not None
        or session.totp_elevated_until is None
        or _parse_iso_utc(session.totp_elevated_until) <= now
    ):
        return False

    if getattr(request.state, "auth_via_cookie", False):
        raw_elevated = extract_raw_elevated_cookie(request)
        elevated_claims = verify_cookie_payload(
            raw_elevated,
            expected_type="elevated",
            now_ts=now.timestamp(),
        )
        if (
            elevated_claims is None
            or elevated_claims.get("family_id") != principal.family_id
            or elevated_claims.get("sid") != principal.session_id
        ):
            return False
    return True


def require_totp_elevated(
    request: Request,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> ParentPrincipal:
    """Gate high-privilege parent operations behind a 15-minute TOTP window."""
    if not is_session_totp_elevated(request, principal):
        record_auth_anomaly("totp_elevation_required")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TOTP_ELEVATION_REQUIRED",
                "message": "Recent TOTP verification required",
            },
        )
    return principal


def require_totp_active(
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> ParentPrincipal:
    """Require active Google Authenticator TOTP enrollment before paid AI endpoints."""
    cfg = get_config()
    if not cfg.require_totp_for_paid_ai:
        return principal

    storage = get_storage(cfg)
    enr_doc = storage.get_totp_enrollment(principal.family_id)
    if enr_doc is None or TotpEnrollmentV1.model_validate(enr_doc).status != TotpStatus.ACTIVE:
        record_auth_anomaly("totp_active_required_for_paid_ai")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TOTP_ENROLLMENT_REQUIRED",
                "message": "Active Google Authenticator TOTP enrollment is required",
            },
        )
    return principal


def get_builder_principal(request: Request, response: Response) -> BuilderPrincipal:
    """Verify a Plane A GCP IAM Builder token; reject ALL Parent tokens with 403."""
    set_server_time_header(response)
    config = get_config()
    allowed = config.builder_allowed_principals

    # Test-mode header auth requires BOTH header and matching MAMA_TEST_BUILDER_SECRET.
    test_principal = request.headers.get("X-Test-Builder-Principal", "").strip()
    if test_principal:
        if config.env.lower() != "test":
            record_auth_anomaly("builder_header_rejected_non_test")
            raise HTTPException(
                status_code=403,
                detail={"code": "BUILDER_FORBIDDEN", "message": "Forbidden"},
            )
        expected_secret = os.getenv("MAMA_TEST_BUILDER_SECRET", "")
        provided_secret = request.headers.get("X-Test-Builder-Secret", "")
        if not expected_secret or not hmac.compare_digest(expected_secret, provided_secret):
            record_auth_anomaly("builder_bad_test_secret")
            raise HTTPException(
                status_code=403,
                detail={"code": "BUILDER_FORBIDDEN", "message": "Invalid builder credentials"},
            )
        if not allowed or test_principal not in allowed:
            record_auth_anomaly("builder_principal_denied")
            raise HTTPException(
                status_code=403,
                detail={"code": "BUILDER_FORBIDDEN", "message": "Principal not allowed"},
            )
        return BuilderPrincipal(email=test_principal, subject=f"test:{test_principal}")

    token = _extract_bearer_token(request)
    if token is None:
        raise HTTPException(
            status_code=401,
            detail={"code": "MISSING_BUILDER_TOKEN", "message": "Builder OIDC token required"},
        )

    # Explicitly detect and reject any Parent token presented to Plane A.
    if config.env.lower() == "test" and _verify_test_parent_jwt(token) is not None:
        record_auth_anomaly("parent_token_on_builder_plane")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "BUILDER_PLANE_FORBIDDEN",
                "message": "Parent tokens are forbidden on /internal/builder/*",
            },
        )

    try:
        claims = _verify_google_oidc_token(token, audience=None)
    except Exception:
        record_auth_anomaly("invalid_builder_token")
        raise HTTPException(
            status_code=403,
            detail={"code": "BUILDER_FORBIDDEN", "message": "Invalid builder OIDC token"},
        ) from None

    email = str(claims.get("email", "")).strip()
    issuer = str(claims.get("iss", ""))
    email_verified = bool(claims.get("email_verified", False))
    if (
        issuer not in ("https://accounts.google.com", "accounts.google.com")
        or not email_verified
        or not email
        or email not in allowed
        or (config.web_client_id and claims.get("aud") == config.web_client_id)
    ):
        record_auth_anomaly("builder_principal_denied")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "BUILDER_PLANE_FORBIDDEN",
                "message": "Principal is not authorized for builder plane",
            },
        )

    return BuilderPrincipal(email=email, subject=str(claims.get("sub", email)))
