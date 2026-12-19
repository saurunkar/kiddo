"""Plane B Parent endpoints: TOTP, sessions, VPC consent, and DPDP deletion."""

from __future__ import annotations

import logging
import math
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from src.auth.dependencies import (
    ParentPrincipal,
    get_parent_principal,
    require_totp_elevated,
    set_server_time_header,
)
from src.auth.totp import (
    build_otpauth_uri,
    generate_backup_codes,
    generate_base32_secret,
    hash_backup_code,
    verify_backup_code,
    verify_totp_code,
)
from src.contracts.models import (
    AccountStatus,
    ConsentReceiptV1,
    FamilySettingsV1,
    ParentAuthSessionV1,
    TotpEnrollmentV1,
    TotpStatus,
)
from src.quotas.metrics import record_429, record_auth_anomaly
from src.quotas.rate_limiter import check_rate_limit
from src.quotas.telemetry import emit_telemetry
from src.storage.crypto import decrypt_pii, encrypt_pii
from src.storage.repository import StorageBackend, get_storage

logger = logging.getLogger("mama.auth.parent")

router = APIRouter(prefix="/v1/parent", tags=["parent-auth"])

_TOTP_MAX_FAILED_ATTEMPTS = 5
_TOTP_BASE_LOCKOUT_SEC = 900
_TOTP_MAX_LOCKOUT_SEC = 86_400
_TOTP_ELEVATION_MINUTES = 15
_CLOCK_SKEW_WARN_SEC = 60.0


class TotpVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=6, max_length=8)


class TotpRecoverRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    backup_code: str = Field(min_length=6, max_length=32)


class ConsentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consent_version: str = Field(default="1.0", min_length=1, max_length=32)
    vpc_method: str = Field(min_length=1, max_length=64)
    allow_real_name: bool = True
    allow_book_uploads: bool = False
    allow_live_voice: bool = False
    grievance_ref: str = Field(
        default="grievance@mama.educator.local", min_length=3, max_length=128
    )


def _totp_aad(family_id: str) -> str:
    return f"totp:{family_id}"


def _parse_client_time_skew(request: Request, server_now: datetime) -> tuple[bool, int | None]:
    raw = request.headers.get("X-Client-Time-UTC", "").strip()
    if not raw:
        return False, None
    try:
        client_dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if client_dt.tzinfo is None:
            client_dt = client_dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return False, None
    skew_sec = abs((server_now - client_dt).total_seconds())
    return skew_sec > _CLOCK_SKEW_WARN_SEC, int(round(skew_sec))


def _ensure_family_and_session(
    storage: StorageBackend,
    principal: ParentPrincipal,
    now_utc: datetime,
) -> ParentAuthSessionV1:
    family_id = principal.family_id
    if storage.get_family(family_id) is None:
        family = FamilySettingsV1(family_id=family_id, updated_at=now_utc)
        storage.put_family(family_id, family.model_dump(mode="json"))

    def _session_updater(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any], ParentAuthSessionV1]:
        if current is None:
            revocation_doc = storage.get_global_state(f"tokens_valid_after:{family_id}")
            valid_after = (
                datetime.fromisoformat(
                    str(revocation_doc["tokens_valid_after"]).replace("Z", "+00:00")
                )
                if revocation_doc and revocation_doc.get("tokens_valid_after")
                else principal.issued_at
            )
            session = ParentAuthSessionV1(
                family_id=family_id,
                session_id=principal.session_id,
                account_status=AccountStatus.ACTIVE,
                tokens_valid_after=valid_after,
            )
        else:
            session = ParentAuthSessionV1.model_validate(current)
        return session.model_dump(mode="json"), session

    return storage.update_in_transaction(
        "parent_sessions",
        f"{family_id}:{principal.session_id}",
        _session_updater,
    )


def _apply_rate_limit_headers(response: Response, headers: dict[str, str]) -> None:
    for key, value in headers.items():
        response.headers[key] = value


@router.post("/totp/enroll")
def enroll_totp(
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Enroll or replace a family's RFC 6238 Google Authenticator TOTP secret."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)

    storage = get_storage()
    _ensure_family_and_session(storage, principal, now_utc)

    raw_secret = generate_base32_secret()
    wrapped_secret = encrypt_pii(raw_secret, aad=_totp_aad(principal.family_id))
    backup_codes = generate_backup_codes(count=8)
    hashed_codes = [hash_backup_code(code) for code in backup_codes]

    enrollment = TotpEnrollmentV1(
        family_id=principal.family_id,
        kms_wrapped_secret=wrapped_secret,
        last_verified_totp_step=-1,
        hashed_backup_codes=hashed_codes,
        failed_attempts=0,
        locked_until=None,
        enrolled_at=now_utc,
        status=TotpStatus.PENDING,
    )
    storage.put_totp_enrollment(principal.family_id, enrollment.model_dump(mode="json"))

    # Revoke any prior elevation until the newly enrolled secret is verified.
    storage.update_in_transaction(
        "parent_sessions",
        f"{principal.family_id}:{principal.session_id}",
        lambda cur: (
            (
                ParentAuthSessionV1.model_validate(cur)
                .model_copy(update={"totp_elevated_until": None})
                .model_dump(mode="json"),
                None,
            )
            if cur is not None
            else (None, None)
        ),
    )

    otpauth_uri = build_otpauth_uri(raw_secret, principal.email_masked)
    emit_telemetry("totp_enrolled", principal.family_id, storage=storage)
    logger.info("totp_enrolled family_id=%s status=%s", principal.family_id, TotpStatus.PENDING.value)

    return {
        "status": TotpStatus.PENDING.value,
        "otpauth_uri": otpauth_uri,
        "setup_key": raw_secret,
        "deep_link_uri": otpauth_uri,
        "backup_codes": backup_codes,
    }


@router.post("/totp/verify")
def verify_totp(
    body: TotpVerifyRequest,
    request: Request,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Verify a TOTP code with replay prevention, lockout, and 15m elevation."""
    rl_headers = check_rate_limit("totp_verify", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)
    clock_skew_warning, clock_skew_sec = _parse_client_time_skew(request, now_utc)

    storage = get_storage()
    _ensure_family_and_session(storage, principal, now_utc)

    def _verify_txn(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any] | None, tuple[str, int]]:
        if current is None:
            return None, ("NOT_ENROLLED", 0)

        enrollment = TotpEnrollmentV1.model_validate(current)

        # Reject while in active lockout window.
        if enrollment.locked_until is not None:
            locked_until = (
                enrollment.locked_until
                if enrollment.locked_until.tzinfo is not None
                else enrollment.locked_until.replace(tzinfo=timezone.utc)
            )
            if locked_until > now_utc:
                retry_after = max(1, math.ceil((locked_until - now_utc).total_seconds()))
                return enrollment.model_dump(mode="json"), ("LOCKED", retry_after)

        raw_secret = decrypt_pii(
            enrollment.kms_wrapped_secret, aad=_totp_aad(principal.family_id)
        )
        ok, matched_step = verify_totp_code(
            raw_secret,
            body.code,
            now_ts=now_utc.timestamp(),
            valid_window=1,
        )
        if not ok or matched_step is None:
            failed = enrollment.failed_attempts + 1
            locked_until_new: datetime | None = None
            retry_after = 0
            if failed >= _TOTP_MAX_FAILED_ATTEMPTS:
                exponent = min(failed - _TOTP_MAX_FAILED_ATTEMPTS, 6)
                lockout_sec = min(
                    _TOTP_BASE_LOCKOUT_SEC * (2**exponent), _TOTP_MAX_LOCKOUT_SEC
                )
                locked_until_new = now_utc + timedelta(seconds=lockout_sec)
                retry_after = lockout_sec
            updated = enrollment.model_copy(
                update={"failed_attempts": failed, "locked_until": locked_until_new}
            )
            outcome = "LOCKED_NOW" if locked_until_new is not None else "INVALID"
            return updated.model_dump(mode="json"), (outcome, retry_after)

        if matched_step <= enrollment.last_verified_totp_step:
            return enrollment.model_dump(mode="json"), ("REPLAY", 0)

        updated = enrollment.model_copy(
            update={
                "last_verified_totp_step": matched_step,
                "failed_attempts": 0,
                "locked_until": None,
                "status": TotpStatus.ACTIVE,
            }
        )
        return updated.model_dump(mode="json"), ("OK", matched_step)

    outcome, value = storage.update_in_transaction(
        "totp_enrollments", principal.family_id, _verify_txn
    )

    if outcome == "NOT_ENROLLED":
        raise HTTPException(
            status_code=404,
            detail={"code": "TOTP_NOT_ENROLLED", "message": "TOTP is not enrolled"},
        )
    if outcome in ("LOCKED", "LOCKED_NOW"):
        record_auth_anomaly("totp_locked")
        record_429("totp_lockout")
        emit_telemetry(
            "totp_locked",
            principal.family_id,
            metadata={"retry_after_sec": value},
            storage=storage,
        )
        raise HTTPException(
            status_code=429,
            detail={
                "code": "TOTP_LOCKED",
                "message": "Too many failed TOTP attempts; temporarily locked",
                "retry_after_sec": value,
            },
            headers={"Retry-After": str(value)},
        )
    if outcome == "INVALID":
        record_auth_anomaly("totp_verify_failed")
        emit_telemetry("totp_verify_failed", principal.family_id, storage=storage)
        raise HTTPException(
            status_code=401,
            detail={"code": "TOTP_INVALID", "message": "Invalid authenticator code"},
        )
    if outcome == "REPLAY":
        record_auth_anomaly("totp_replay_blocked")
        emit_telemetry("totp_replay_blocked", principal.family_id, storage=storage)
        raise HTTPException(
            status_code=401,
            detail={
                "code": "TOTP_REPLAY_BLOCKED",
                "message": "Authenticator code step was already used",
            },
        )

    elevated_until = now_utc + timedelta(minutes=_TOTP_ELEVATION_MINUTES)

    def _elevate(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any], ParentAuthSessionV1]:
        base = (
            ParentAuthSessionV1.model_validate(current)
            if current is not None
            else ParentAuthSessionV1(
                family_id=principal.family_id,
                session_id=principal.session_id,
                tokens_valid_after=principal.issued_at,
            )
        )
        updated_session = base.model_copy(update={"totp_elevated_until": elevated_until})
        return updated_session.model_dump(mode="json"), updated_session

    storage.update_in_transaction(
        "parent_sessions",
        f"{principal.family_id}:{principal.session_id}",
        _elevate,
    )
    emit_telemetry(
        "totp_verified",
        principal.family_id,
        metadata={"clock_skew_warning": clock_skew_warning},
        storage=storage,
    )

    return {
        "verified": True,
        "status": TotpStatus.ACTIVE.value,
        "totp_elevated_until": elevated_until.isoformat().replace("+00:00", "Z"),
        "clock_skew_warning": clock_skew_warning,
        "clock_skew_sec": clock_skew_sec,
        "server_time_utc": response.headers["X-Server-Time-UTC"],
    }


@router.post("/totp/recover")
def recover_totp(
    body: TotpRecoverRequest,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Consume one single-use PBKDF2 backup code and rotate the TOTP enrollment."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)

    storage = get_storage()
    _ensure_family_and_session(storage, principal, now_utc)

    new_secret = generate_base32_secret()
    new_wrapped = encrypt_pii(new_secret, aad=_totp_aad(principal.family_id))

    def _recover_txn(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any] | None, tuple[bool, int, str]]:
        if current is None:
            return None, (False, 0, "NOT_ENROLLED")
        enrollment = TotpEnrollmentV1.model_validate(current)
        match_idx: int | None = None
        for idx, hashed in enumerate(enrollment.hashed_backup_codes):
            if verify_backup_code(body.backup_code, hashed):
                match_idx = idx
                break
        if match_idx is None:
            updated = enrollment.model_copy(
                update={"failed_attempts": enrollment.failed_attempts + 1}
            )
            return updated.model_dump(mode="json"), (False, len(enrollment.hashed_backup_codes), "INVALID")

        remaining = [
            hashed for i, hashed in enumerate(enrollment.hashed_backup_codes) if i != match_idx
        ]
        rotated = enrollment.model_copy(
            update={
                "kms_wrapped_secret": new_wrapped,
                "last_verified_totp_step": -1,
                "hashed_backup_codes": remaining,
                "failed_attempts": 0,
                "locked_until": None,
                "enrolled_at": now_utc,
                "status": TotpStatus.PENDING,
            }
        )
        return rotated.model_dump(mode="json"), (True, len(remaining), "OK")

    ok, remaining_count, reason = storage.update_in_transaction(
        "totp_enrollments", principal.family_id, _recover_txn
    )
    if not ok:
        if reason == "NOT_ENROLLED":
            raise HTTPException(
                status_code=404,
                detail={"code": "TOTP_NOT_ENROLLED", "message": "TOTP is not enrolled"},
            )
        record_auth_anomaly("backup_code_invalid")
        emit_telemetry("totp_recovery_failed", principal.family_id, storage=storage)
        raise HTTPException(
            status_code=401,
            detail={"code": "BACKUP_CODE_INVALID", "message": "Invalid or used backup code"},
        )

    # Clear elevation until the rotated authenticator secret is verified.
    storage.update_in_transaction(
        "parent_sessions",
        f"{principal.family_id}:{principal.session_id}",
        lambda cur: (
            (
                ParentAuthSessionV1.model_validate(cur)
                .model_copy(update={"totp_elevated_until": None})
                .model_dump(mode="json"),
                None,
            )
            if cur is not None
            else (None, None)
        ),
    )

    otpauth_uri = build_otpauth_uri(new_secret, principal.email_masked)
    emit_telemetry(
        "totp_recovered",
        principal.family_id,
        metadata={"remaining_backup_codes": remaining_count},
        storage=storage,
    )
    return {
        "recovered": True,
        "status": TotpStatus.PENDING.value,
        "otpauth_uri": otpauth_uri,
        "setup_key": new_secret,
        "deep_link_uri": otpauth_uri,
        "remaining_backup_codes": remaining_count,
    }


@router.get("/sessions")
def list_sessions(
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """List parent sessions for the authenticated family."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)

    storage = get_storage()
    _ensure_family_and_session(storage, principal, now_utc)
    sessions = [
        ParentAuthSessionV1.model_validate(doc).model_dump(mode="json")
        for doc in storage.list_parent_sessions(principal.family_id)
    ]
    return {"family_id": principal.family_id, "sessions": sessions}


@router.post("/sessions/revoke-all")
def revoke_all_sessions(
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Revoke all parent sessions by advancing tokens_valid_after to now."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)

    storage = get_storage()
    storage.put_global_state(
        f"tokens_valid_after:{principal.family_id}",
        {
            "family_id": principal.family_id,
            "tokens_valid_after": now_utc.isoformat(),
        },
    )

    items = storage.list_items("parent_sessions", filters={"family_id": principal.family_id})
    for doc_id, doc in items:
        session = ParentAuthSessionV1.model_validate(doc).model_copy(
            update={
                "tokens_valid_after": now_utc,
                "totp_elevated_until": None,
                "revoked_at": now_utc,
            }
        )
        storage.put_doc("parent_sessions", doc_id, session.model_dump(mode="json"))

    emit_telemetry("sessions_revoked_all", principal.family_id, storage=storage)
    return {
        "revoked": True,
        "tokens_valid_after": now_utc.isoformat().replace("+00:00", "Z"),
        "revoked_count": len(items),
    }


@router.post("/consent")
def record_consent(
    body: ConsentCreateRequest,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Record an immutable DPDP Verifiable Parental Consent (VPC) receipt."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    now_utc = set_server_time_header(response)

    storage = get_storage()
    _ensure_family_and_session(storage, principal, now_utc)

    receipt = ConsentReceiptV1(
        consent_id=f"cns-{uuid.uuid4().hex}",
        family_id=principal.family_id,
        consent_version=body.consent_version,
        accepted_at=now_utc,
        vpc_method=body.vpc_method,
        allow_real_name=body.allow_real_name,
        allow_book_uploads=body.allow_book_uploads,
        allow_live_voice=body.allow_live_voice,
        grievance_ref=body.grievance_ref,
    )
    storage.put_consent(receipt.consent_id, receipt.model_dump(mode="json"))
    emit_telemetry(
        "consent_recorded",
        principal.family_id,
        metadata={
            "consent_version": receipt.consent_version,
            "allow_real_name": receipt.allow_real_name,
            "allow_book_uploads": receipt.allow_book_uploads,
            "allow_live_voice": receipt.allow_live_voice,
        },
        storage=storage,
    )
    return receipt.model_dump(mode="json")


@router.get("/consent")
def get_consent(
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Return the latest active VPC consent receipt and history for the family."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    set_server_time_header(response)

    storage = get_storage()
    receipts = [
        ConsentReceiptV1.model_validate(doc)
        for doc in storage.list_consents(principal.family_id)
    ]
    receipts.sort(key=lambda r: r.accepted_at, reverse=True)
    active = next((r for r in receipts if r.revoked_at is None), None)
    return {
        "family_id": principal.family_id,
        "active_consent": active.model_dump(mode="json") if active else None,
        "history": [r.model_dump(mode="json") for r in receipts],
    }


@router.delete("/children/{child_id}")
def delete_child(
    child_id: str,
    response: Response,
    principal: ParentPrincipal = Depends(require_totp_elevated),
) -> dict[str, Any]:
    """TOTP-elevated cascading DPDP deletion of a single child profile."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    set_server_time_header(response)

    storage = get_storage()
    child_doc = storage.get_child(child_id)
    if child_doc is None or child_doc.get("family_id") != principal.family_id:
        raise HTTPException(
            status_code=404,
            detail={"code": "CHILD_NOT_FOUND", "message": "Child profile not found"},
        )

    counts = storage.delete_child_cascade(principal.family_id, child_id)
    emit_telemetry(
        "child_deleted",
        principal.family_id,
        metadata={"deleted_counts": counts},
        storage=storage,
    )
    return {"deleted": True, "child_id": child_id, "counts": counts}


@router.delete("/account")
def delete_account(
    response: Response,
    principal: ParentPrincipal = Depends(require_totp_elevated),
) -> dict[str, Any]:
    """TOTP-elevated cascading DPDP deletion of an entire family account."""
    rl_headers = check_rate_limit("parent_api", principal.family_id)
    _apply_rate_limit_headers(response, rl_headers)
    set_server_time_header(response)

    storage = get_storage()
    counts = storage.delete_family_cascade(principal.family_id)
    logger.info("family_account_deleted family_id=%s", principal.family_id)
    return {"deleted": True, "family_id": principal.family_id, "counts": counts}
