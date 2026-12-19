"""Plane A Builder admin endpoints under /internal/builder (GCP IAM OIDC only)."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field

from src.auth.dependencies import (
    BuilderPrincipal,
    get_builder_principal,
    set_server_time_header,
)
from src.contracts.models import (
    AccountStatus,
    FamilySettingsV1,
    ParentAuthSessionV1,
    PlanTier,
)
from src.quotas.metrics import get_metrics_snapshot
from src.quotas.quota_service import (
    current_date_ist,
    get_ai_budget_state,
    get_effective_limits,
    set_ai_budget_ceiling,
    set_family_quota_override,
)
from src.quotas.rate_limiter import check_rate_limit
from src.storage.repository import get_storage

logger = logging.getLogger("mama.auth.builder")

router = APIRouter(prefix="/internal/builder", tags=["builder-admin"])


class FamilyStatusUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: AccountStatus
    reason: str | None = Field(default=None, max_length=256)


class QuotaOverrideRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_tier: PlanTier | None = None
    override_limits: dict[str, int] | None = None


class AiBudgetUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    daily_ai_spend_ceiling_micros: int = Field(ge=0)
    reset_spend: bool = False


def _apply_rl_headers(response: Response, headers: dict[str, str]) -> None:
    for key, value in headers.items():
        response.headers[key] = value


@router.post("/families/{family_id}/status")
def set_family_status(
    family_id: str,
    body: FamilyStatusUpdateRequest,
    response: Response,
    builder: BuilderPrincipal = Depends(get_builder_principal),
) -> dict[str, Any]:
    """Activate or suspend a family tenant (Plane A admin only)."""
    _apply_rl_headers(response, check_rate_limit("builder_api", builder.email))
    now_utc = set_server_time_header(response)

    storage = get_storage()

    def _updater(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any], FamilySettingsV1]:
        if current is None:
            fam = FamilySettingsV1(
                family_id=family_id,
                account_status=body.status,
                updated_at=now_utc,
            )
        else:
            fam = FamilySettingsV1.model_validate(current).model_copy(
                update={"account_status": body.status, "updated_at": now_utc}
            )
        return fam.model_dump(mode="json"), fam

    updated = storage.update_in_transaction("families", family_id, _updater)

    # Propagate account_status onto tracked sessions for immediate enforcement.
    for doc_id, doc in storage.list_items("parent_sessions", filters={"family_id": family_id}):
        session = ParentAuthSessionV1.model_validate(doc).model_copy(
            update={
                "account_status": body.status,
                "totp_elevated_until": (
                    None if body.status == AccountStatus.SUSPENDED else doc.get("totp_elevated_until")
                ),
            }
        )
        storage.put_doc("parent_sessions", doc_id, session.model_dump(mode="json"))

    logger.info(
        "builder_family_status_updated family_id=%s status=%s",
        family_id,
        body.status.value,
    )
    return {
        "family_id": updated.family_id,
        "account_status": updated.account_status.value,
        "updated_at": updated.updated_at.isoformat().replace("+00:00", "Z")
        if updated.updated_at
        else None,
    }


@router.post("/families/{family_id}/quota-override")
def override_family_quota(
    family_id: str,
    body: QuotaOverrideRequest,
    response: Response,
    builder: BuilderPrincipal = Depends(get_builder_principal),
) -> dict[str, Any]:
    """Update a family's plan tier and/or per-metric quota overrides."""
    _apply_rl_headers(response, check_rate_limit("builder_api", builder.email))
    set_server_time_header(response)

    storage = get_storage()
    ledger = set_family_quota_override(
        storage,
        family_id,
        plan_tier=body.plan_tier,
        override_limits=body.override_limits,
    )
    logger.info(
        "builder_quota_override family_id=%s plan_tier=%s",
        family_id,
        ledger.plan_tier.value,
    )
    return {
        "family_id": family_id,
        "plan_tier": ledger.plan_tier.value,
        "period_date_ist": ledger.period_date_ist,
        "builder_override_limits": ledger.builder_override_limits,
        "effective_limits": get_effective_limits(ledger),
    }


@router.post("/ai-budget")
def update_ai_budget(
    body: AiBudgetUpdateRequest,
    response: Response,
    builder: BuilderPrincipal = Depends(get_builder_principal),
) -> dict[str, Any]:
    """Update the global daily AI spend ceiling and optionally reset today's spend."""
    _apply_rl_headers(response, check_rate_limit("builder_api", builder.email))
    set_server_time_header(response)

    storage = get_storage()
    state = set_ai_budget_ceiling(
        storage,
        body.daily_ai_spend_ceiling_micros,
        reset_spend=body.reset_spend,
    )
    logger.info(
        "builder_ai_budget_updated ceiling=%s circuit_open=%s",
        state["daily_ai_spend_ceiling_micros"],
        state["circuit_open"],
    )
    return state


@router.get("/metrics")
def get_builder_metrics(
    response: Response,
    builder: BuilderPrincipal = Depends(get_builder_principal),
) -> dict[str, Any]:
    """Return strictly non-PII operational metrics across tenants."""
    _apply_rl_headers(response, check_rate_limit("builder_api", builder.email))
    set_server_time_header(response)

    storage = get_storage()
    today_ist = current_date_ist()

    families = storage.list_families()
    active_families = sum(
        1 for f in families if f.get("account_status", AccountStatus.ACTIVE.value) == AccountStatus.ACTIVE.value
    )
    suspended_families = len(families) - active_families
    total_children = len(storage.list_children())

    quotas_today = storage.list_usage_quotas(period_date_ist=today_ist)
    quota_totals = {
        "live_voice_sec_used": sum(int(q.get("live_voice_sec_used", 0)) for q in quotas_today),
        "book_uploads_today": sum(int(q.get("book_uploads_today", 0)) for q in quotas_today),
        "book_pages_processed": sum(int(q.get("book_pages_processed", 0)) for q in quotas_today),
        "custom_packs_generated_today": sum(
            int(q.get("custom_packs_generated_today", 0)) for q in quotas_today
        ),
        "tts_chars_used": sum(int(q.get("tts_chars_used", 0)) for q in quotas_today),
        "estimated_ai_cost_micros": sum(
            int(q.get("estimated_ai_cost_micros", 0)) for q in quotas_today
        ),
    }

    counters = get_metrics_snapshot()
    ai_budget = get_ai_budget_state(storage, date_ist=today_ist)

    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "date_ist": today_ist,
        "active_families": active_families,
        "suspended_families": suspended_families,
        "total_children": total_children,
        "quota_usage_totals": quota_totals,
        "rate_limit_429_total": counters["rate_limit_429_total"],
        "rate_limit_429_by_route": counters["rate_limit_429_by_route"],
        "auth_anomalies_total": counters["auth_anomalies_total"],
        "auth_anomalies_by_kind": counters["auth_anomalies_by_kind"],
        "global_ai_spend": ai_budget,
    }
