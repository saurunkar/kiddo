"""FastAPI router for per-child daily timer management."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from src.auth.dependencies import (
    ParentPrincipal,
    get_parent_principal,
    require_totp_elevated,
    set_server_time_header,
)
from src.quotas.rate_limiter import check_rate_limit
from src.quotas.telemetry import emit_telemetry
from src.storage.repository import StorageBackend, get_storage
from src.timer.service import (
    TIMER_LEASE_DURATION_SEC,
    apply_heartbeat,
    apply_override,
    get_or_init_ledger,
    get_timer_lease,
    set_paused,
)

router = APIRouter(prefix="/v1/timer", tags=["timer"])


class TimerHeartbeatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    child_id: str = Field(default="default", min_length=1, max_length=128)
    boot_id: str = Field(min_length=1, max_length=128)
    monotonic_ms: int = Field(ge=0)
    paused: bool | None = None


class TimerPauseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    child_id: str = Field(default="default", min_length=1, max_length=128)
    paused: bool


class TimerOverrideRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    child_id: str = Field(default="default", min_length=1, max_length=128)
    cap_minutes: int = Field(ge=1, le=30)


def _verify_child_belongs_to_family(
    storage: StorageBackend, family_id: str, child_id: str
) -> None:
    if child_id == "default":
        return
    child_doc = storage.get_child(child_id)
    if child_doc is not None and child_doc.get("family_id") != family_id:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TENANT_ISOLATION_VIOLATION",
                "message": "Child does not belong to this family",
            },
        )


def _apply_rl_headers(response: Response, headers: dict[str, str]) -> None:
    for key, value in headers.items():
        response.headers[key] = value


def _apply_lease_headers(
    response: Response,
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    date_ist: str,
) -> None:
    response.headers["X-Timer-Lease-Sec"] = str(TIMER_LEASE_DURATION_SEC)
    lease_doc = get_timer_lease(storage, family_id, child_id, date_ist=date_ist)
    if lease_doc and lease_doc.get("lease_until_utc"):
        response.headers["X-Timer-Lease-Until-UTC"] = str(lease_doc["lease_until_utc"])


@router.get("/{child_id}")
def get_timer(
    child_id: str,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Return the authoritative daily TimerLedger for a child."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    set_server_time_header(response)
    storage = get_storage()
    _verify_child_belongs_to_family(storage, principal.family_id, child_id)
    ledger = get_or_init_ledger(storage, principal.family_id, child_id)
    _apply_lease_headers(response, storage, principal.family_id, child_id, ledger.date_ist)
    return ledger.model_dump(mode="json")


@router.post("/heartbeat")
def timer_heartbeat(
    body: TimerHeartbeatRequest,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Apply a monotonic device heartbeat (rate-limited 4/60s per child_id)."""
    rate_key = f"{principal.family_id}:{body.child_id}"
    _apply_rl_headers(response, check_rate_limit("timer_heartbeat", rate_key))
    now_utc = set_server_time_header(response)
    storage = get_storage()
    _verify_child_belongs_to_family(storage, principal.family_id, body.child_id)
    prev_ledger = get_or_init_ledger(
        storage,
        principal.family_id,
        body.child_id,
    )
    ledger = apply_heartbeat(
        storage,
        principal.family_id,
        body.child_id,
        boot_id=body.boot_id,
        monotonic_ms=body.monotonic_ms,
        paused=body.paused,
        now_utc=now_utc,
    )
    _apply_lease_headers(response, storage, principal.family_id, body.child_id, ledger.date_ist)

    # Closed-loop agentic hook: when session hits LOCKED for the day, enqueue next-day ADK pack synthesis!
    from src.contracts.models import LockState

    if (
        prev_ledger.lock_state != LockState.LOCKED
        and ledger.lock_state == LockState.LOCKED
        and body.child_id != "default"
    ):
        try:
            from src.profiles.router import get_decrypted_child_profile
            from src.tasks.dispatcher import dispatch_next_day_pack_job

            child_profile = get_decrypted_child_profile(
                storage, principal.family_id, body.child_id
            )
            if child_profile is not None:
                dispatch_next_day_pack_job(
                    child=child_profile,
                    date_ist=ledger.date_ist,
                    reason="timer_locked",
                    storage=storage,
                )
        except Exception:
            pass

    return ledger.model_dump(mode="json")


@router.post("/pause")
def timer_pause(
    body: TimerPauseRequest,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Pause or resume a child's daily timer."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    now_utc = set_server_time_header(response)
    storage = get_storage()
    _verify_child_belongs_to_family(storage, principal.family_id, body.child_id)
    ledger = set_paused(
        storage,
        principal.family_id,
        body.child_id,
        paused=body.paused,
        now_utc=now_utc,
    )
    _apply_lease_headers(response, storage, principal.family_id, body.child_id, ledger.date_ist)
    return ledger.model_dump(mode="json")


@router.post("/override")
def timer_override(
    body: TimerOverrideRequest,
    response: Response,
    principal: ParentPrincipal = Depends(require_totp_elevated),
) -> dict[str, Any]:
    """TOTP-elevated parent-only same-day timer cap override (1..30 minutes)."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    set_server_time_header(response)
    storage = get_storage()
    _verify_child_belongs_to_family(storage, principal.family_id, body.child_id)
    ledger = apply_override(
        storage,
        principal.family_id,
        body.child_id,
        cap_minutes=body.cap_minutes,
    )
    emit_telemetry(
        "timer_override",
        principal.family_id,
        child_id=body.child_id,
        metadata={
            "cap_minutes": ledger.cap_minutes,
            "override_count": ledger.override_count,
        },
        storage=storage,
    )
    return ledger.model_dump(mode="json")
