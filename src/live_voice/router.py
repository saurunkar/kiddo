"""FastAPI router for Gemini 4 Live ephemeral voice session minting and revocation.

Provides clean injectable hooks so Stage 3 can wire Firestore-backed TimerLedger,
ConsentReceiptV1, UsageQuotaLedgerV1, ChildProfileV1, and rate_limiter without
modifying this module.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from opentelemetry import trace
from pydantic import BaseModel, ConfigDict, Field

from src.config import AppConfig, get_config
from src.contracts.models import (
    ChildProfileV1,
    ConsentReceiptV1,
    LockState,
    PackScene,
    TimerLedger,
    UsageQuotaLedgerV1,
)
from src.live_voice.live4_service import LiveVoiceSessionManager
from src.observability import extract_trace_context

tracer = trace.get_tracer("mama.live_voice")


class LiveTokenRequest(BaseModel):
    """Strict request schema for POST /v1/voice/live-token."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    child_id: str = Field(min_length=1, max_length=128)
    scene: PackScene
    thinking_level: str = Field(default="MINIMAL", min_length=1, max_length=16)
    tools: list[dict[str, Any]] | None = None
    use_live_api: bool = False


class RevokeSessionResponse(BaseModel):
    """Response schema for DELETE /v1/voice/live-token/{session_id}."""

    model_config = ConfigDict(extra="forbid")

    revoked: bool
    session_id: str
    child_id: str


@dataclass
class LiveVoiceDependencies:
    """Injectable hooks decoupling voice routing from storage and rate limiting."""

    session_manager: LiveVoiceSessionManager = field(default_factory=LiveVoiceSessionManager)
    config_provider: Callable[[], AppConfig] = get_config
    get_child_profile: Callable[[str, str], ChildProfileV1 | None] = lambda _fid, _cid: None
    get_consent_receipt: Callable[[str], ConsentReceiptV1 | None] = lambda _fid: None
    get_timer_ledger: Callable[[str, str], TimerLedger | None] = lambda _fid, _cid: None
    get_quota_ledger: Callable[[str], UsageQuotaLedgerV1 | None] = lambda _fid: None
    quota_allows: Callable[[UsageQuotaLedgerV1 | None], bool] = lambda _ledger: True
    rate_limiter: Callable[[str, str], bool] = lambda _fid, _route: True
    is_circuit_breaker_open: Callable[[], bool] = lambda: False


_default_deps = LiveVoiceDependencies()


def get_live_voice_deps() -> LiveVoiceDependencies:
    """FastAPI dependency returning default LiveVoiceDependencies (override in Stage 3 / tests)."""
    return _default_deps


def _compute_timer_remaining_sec(ledger: TimerLedger | None, child: ChildProfileV1) -> tuple[int, LockState]:
    if ledger is None:
        return child.cap_minutes * 60, LockState.ACTIVE
    cap_sec = ledger.cap_minutes * 60
    remaining = max(0, cap_sec - ledger.consumed_sec)
    if remaining == 0:
        return 0, LockState.LOCKED
    return remaining, ledger.lock_state


def create_live_voice_router(
    deps_provider: Callable[[], LiveVoiceDependencies] = get_live_voice_deps,
) -> APIRouter:
    """Build an APIRouter with injectable dependency hooks."""
    api_router = APIRouter(prefix="/v1/voice", tags=["live_voice"])

    @api_router.post("/live-token")
    async def mint_live_token(
        body: LiveTokenRequest,
        request: Request,
        deps: LiveVoiceDependencies = Depends(deps_provider),
    ) -> dict[str, Any]:
        ctx = extract_trace_context(request.headers)
        with tracer.start_as_current_span("POST /v1/voice/live-token", context=ctx):
            if not deps.rate_limiter(body.family_id, "POST /v1/voice/live-token"):
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded for live voice token minting.",
                )

            child = deps.get_child_profile(body.family_id, body.child_id)
            if child is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Child profile not found.",
                )

            consent = deps.get_consent_receipt(body.family_id)
            consent_allow_live_voice = bool(
                consent is not None and consent.revoked_at is None and consent.allow_live_voice
            )

            ledger = deps.get_timer_ledger(body.family_id, body.child_id)
            timer_remaining_sec, lock_state = _compute_timer_remaining_sec(ledger, child)

            quota_ledger = deps.get_quota_ledger(body.family_id)
            quota_ok = bool(deps.quota_allows(quota_ledger))

            try:
                return deps.session_manager.mint_live_session(
                    child,
                    body.scene,
                    consent_allow_live_voice=consent_allow_live_voice,
                    timer_remaining_sec=timer_remaining_sec,
                    lock_state=lock_state,
                    quota_allows=quota_ok,
                    circuit_breaker_open=bool(deps.is_circuit_breaker_open()),
                    config=deps.config_provider(),
                    use_live_api=body.use_live_api,
                    thinking_level=body.thinking_level,
                    tools=body.tools,
                )
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=str(exc),
                ) from exc

    @api_router.delete("/live-token/{session_id}", response_model=RevokeSessionResponse)
    async def revoke_live_token(
        session_id: str,
        request: Request,
        child_id: str | None = Query(default=None, min_length=1, max_length=128),
        x_child_id: str | None = Header(default=None, alias="X-Child-Id"),
        deps: LiveVoiceDependencies = Depends(deps_provider),
    ) -> RevokeSessionResponse:
        ctx = extract_trace_context(request.headers)
        with tracer.start_as_current_span("DELETE /v1/voice/live-token", context=ctx):
            resolved_child_id = child_id or x_child_id
            if not resolved_child_id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="child_id query parameter or X-Child-Id header is required.",
                )
            revoked = deps.session_manager.revoke_session(resolved_child_id, session_id)
            if not revoked:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Active live voice session not found.",
                )
            return RevokeSessionResponse(
                revoked=True,
                session_id=session_id,
                child_id=resolved_child_id,
            )

    return api_router


router = create_live_voice_router()
