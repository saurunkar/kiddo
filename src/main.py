"""Unified Mama Educator Cloud Run service entrypoint.

Supports SERVICE_ROLE=api | worker | parent-agent | all so one immutable
Artifact Registry digest powers all three Cloud Run services in asia-south1.
"""

from __future__ import annotations

import os
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from src.auth import builder_router, get_parent_principal, parent_router
from src.auth.dependencies import ParentPrincipal, assert_family_access
from src.book_ingest.router import router as book_ingest_router
from src.config import get_config
from src.contracts.models import DailyPackV1, UsageQuotaLedgerV1
from src.evergreen.catalog_store import get_catalog_store
from src.evergreen.factory import hydrate_pack_for_child
from src.evergreen.router import router as evergreen_router
from src.live_voice.live4_service import LiveVoiceSessionManager
from src.live_voice.router import LiveVoiceDependencies, create_live_voice_router
from src.observability import configure_logging, configure_tracing, extract_trace_context
from src.pack_planner.router import router as pack_planner_router
from src.parent_agent.router import (
    QuarantineListResponse,
    QuarantineReviewRequest,
    evaluate_a2a_parent_gate,
    router as parent_agent_router,
)
from src.parent_agent.store import QuarantineItem, QuarantineStatus, get_quarantine_store
from src.profiles.router import get_decrypted_child_profile, router as profiles_router
from src.quotas.quota_service import (
    current_date_ist,
    get_effective_limits,
    get_or_create_quota_ledger,
    is_circuit_open,
)
from src.quotas.rate_limiter import check_rate_limit, get_rate_limiter
from src.storage.repository import get_storage
from src.timer.router import router as timer_router
from src.timer.service import get_or_init_ledger

logger = configure_logging("mama.service")
tracer = configure_tracing()
_live_voice_manager = LiveVoiceSessionManager()


def _build_live_voice_deps() -> LiveVoiceDependencies:
    def _get_child(family_id: str, child_id: str) -> Any:
        return get_decrypted_child_profile(get_storage(), family_id, child_id)

    def _get_consent(family_id: str) -> Any:
        from src.contracts.models import ConsentReceiptV1

        storage = get_storage()
        receipts = [ConsentReceiptV1.model_validate(d) for d in storage.list_consents(family_id)]
        receipts.sort(key=lambda r: r.accepted_at, reverse=True)
        return next((r for r in receipts if r.revoked_at is None), None)

    def _get_timer(family_id: str, child_id: str) -> Any:
        return get_or_init_ledger(get_storage(), family_id, child_id, date_ist=current_date_ist())

    def _get_quota(family_id: str) -> UsageQuotaLedgerV1 | None:
        return get_or_create_quota_ledger(get_storage(), family_id, date_ist=current_date_ist())

    def _quota_allows(ledger: UsageQuotaLedgerV1 | None) -> bool:
        if ledger is None:
            return True
        limits = get_effective_limits(ledger)
        return ledger.live_voice_sec_used < limits["live_voice_sec_daily"]

    def _rate_limiter(child_or_family_id: str, route: str) -> bool:
        try:
            route_key = "voice_live_token" if "voice" in route else "parent_api"
            check_rate_limit(route_key, child_or_family_id)
            return True
        except HTTPException:
            return False

    return LiveVoiceDependencies(
        session_manager=_live_voice_manager,
        config_provider=get_config,
        get_child_profile=_get_child,
        get_consent_receipt=_get_consent,
        get_timer_ledger=_get_timer,
        get_quota_ledger=_get_quota,
        quota_allows=_quota_allows,
        rate_limiter=_rate_limiter,
        is_circuit_breaker_open=lambda: is_circuit_open(get_storage(), date_ist=current_date_ist()),
    )


def create_app(service_role: str | None = None) -> FastAPI:
    """Create the FastAPI application configured for the requested SERVICE_ROLE."""
    role = (service_role or os.getenv("SERVICE_ROLE", "all")).strip().lower().replace("_", "-")
    application = FastAPI(title="Mama Educator API", version="1.0.0")

    @application.middleware("http")
    async def trace_and_ip_guard_middleware(request: Request, call_next: Any) -> Response:
        ctx = extract_trace_context(request.headers)
        with tracer.start_as_current_span(f"{request.method} {request.url.path}", context=ctx):
            path = request.url.path
            # Tier 1 anonymous IP rate limit on public /v1/* routes (skips /healthz).
            if path.startswith("/v1/") and get_config().env != "test":
                client_ip = request.client.host if request.client else "unknown"
                bucket_key = "ip_auth" if path.startswith("/v1/parent/totp") else "ip_general"
                try:
                    check_rate_limit(bucket_key, client_ip)
                except HTTPException as exc:
                    return JSONResponse(
                        status_code=exc.status_code,
                        content={"detail": exc.detail},
                        headers=dict(exc.headers or {}),
                    )
            response: Response = await call_next(request)
            logger.info(
                "request_completed",
                extra={
                    "structured": {
                        "method": request.method,
                        "path": path,
                        "status": response.status_code,
                        "role": role,
                    }
                },
            )
            return response

    @application.get("/healthz")
    async def healthz() -> dict[str, str]:
        cfg = get_config()
        return {
            "status": "ok",
            "service": cfg.service_name,
            "role": role,
            "region": cfg.gcp_region,
            "vertex_ai_location": cfg.vertex_ai_location,
        }

    if role in {"api", "all"}:
        application.include_router(parent_router)
        application.include_router(builder_router)
        application.include_router(profiles_router)
        application.include_router(timer_router)
        application.include_router(evergreen_router)
        application.include_router(create_live_voice_router(deps_provider=_build_live_voice_deps))

        # Hydrated per-child evergreen pack endpoint (display_name stays in memory only).
        @application.get("/v1/evergreen/child/{child_id}/today", response_model=DailyPackV1)
        async def get_hydrated_child_today_pack(
            child_id: str,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> DailyPackV1:
            check_rate_limit("packs_api", principal.family_id)
            child = get_decrypted_child_profile(get_storage(), principal.family_id, child_id)
            if child is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")
            store = get_catalog_store()
            day_idx = ((child.curriculum_day_index - 1) % 180) + 1
            pack = store.get_pack(child.age_years, day_idx)
            if pack is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evergreen pack not found")
            return hydrate_pack_for_child(pack, child)

        # Authenticated quarantine review endpoints bound to ParentPrincipal.
        @application.get("/v1/parent/quarantine", response_model=QuarantineListResponse)
        async def list_parent_quarantine(
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> QuarantineListResponse:
            check_rate_limit("parent_api", principal.family_id)
            items = get_quarantine_store().list_for_family(
                principal.family_id, status=QuarantineStatus.PENDING
            )
            return QuarantineListResponse(family_id=principal.family_id, items=items)

        @application.post("/v1/parent/quarantine/{artifact_id}/review", response_model=QuarantineItem)
        async def review_parent_quarantine(
            artifact_id: str,
            body: QuarantineReviewRequest,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> QuarantineItem:
            check_rate_limit("parent_api", principal.family_id)
            item = get_quarantine_store().review_item(principal.family_id, artifact_id, body.approve)
            if item is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quarantine item not found")
            return item

        # Mount book-ingest endpoints protected by ParentPrincipal check.
        def _require_family_match(
            request: Request,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> ParentPrincipal:
            hdr_family = request.headers.get("X-Family-Id")
            if hdr_family:
                assert_family_access(principal, hdr_family)
            return principal

        application.include_router(
            book_ingest_router,
            dependencies=[Depends(_require_family_match)],
        )

    if role in {"worker", "all"}:
        application.include_router(pack_planner_router)
        if role == "worker":
            application.include_router(evergreen_router)
            application.include_router(book_ingest_router)

    if role == "parent-agent":
        application.include_router(parent_agent_router)
    elif role == "all":
        application.post("/a2a/parent-gate/evaluate")(evaluate_a2a_parent_gate)

    return application


app = create_app()
