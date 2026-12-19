"""Transactional per-family quota enforcement and global AI spend circuit-breaker."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException

from src.config import AppConfig, get_config
from src.contracts.models import PlanTier, UsageQuotaLedgerV1
from src.quotas.metrics import record_429
from src.storage.repository import StorageBackend

IST_TZ = timezone(timedelta(hours=5, minutes=30))

PLAN_TIER_LIMITS: dict[PlanTier, dict[str, int]] = {
    PlanTier.FREE: {
        "live_voice_sec_daily": 180,
        "book_uploads_daily": 1,
        "book_pages_max": 30,
        "custom_packs_daily": 1,
    },
    PlanTier.STANDARD: {
        "live_voice_sec_daily": 600,
        "book_uploads_daily": 3,
        "book_pages_max": 30,
        "custom_packs_daily": 3,
    },
    PlanTier.PREMIUM: {
        "live_voice_sec_daily": 1800,
        "book_uploads_daily": 5,
        "book_pages_max": 30,
        "custom_packs_daily": 10,
    },
}

ALLOWED_OVERRIDE_KEYS: frozenset[str] = frozenset(
    {
        "live_voice_sec_daily",
        "book_uploads_daily",
        "book_pages_max",
        "custom_packs_daily",
    }
)

AI_BUDGET_DOC_KEY = "ai_budget"


def current_date_ist(now_utc: datetime | None = None) -> str:
    """Return current YYYY-MM-DD date string in IST (UTC+05:30, no DST)."""
    dt = now_utc or datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST_TZ).strftime("%Y-%m-%d")


def _quota_doc_key(family_id: str, period_date_ist: str) -> str:
    return f"{family_id}:{period_date_ist}"


def _override_state_key(family_id: str) -> str:
    return f"quota_override:{family_id}"


def get_effective_limits(ledger: UsageQuotaLedgerV1) -> dict[str, int]:
    """Merge tier default limits with Builder override limits."""
    defaults = dict(PLAN_TIER_LIMITS[ledger.plan_tier])
    for key, value in ledger.builder_override_limits.items():
        if key in ALLOWED_OVERRIDE_KEYS and value >= 0:
            defaults[key] = value
    return defaults


def _resolve_plan_tier_and_overrides(
    storage: StorageBackend, family_id: str
) -> tuple[PlanTier, dict[str, int]]:
    family_doc = storage.get_family(family_id)
    plan_tier = PlanTier.FREE
    if family_doc and family_doc.get("plan_tier"):
        plan_tier = PlanTier(family_doc["plan_tier"])

    override_doc = storage.get_global_state(_override_state_key(family_id))
    overrides: dict[str, int] = {}
    if override_doc:
        raw_overrides = override_doc.get("override_limits") or {}
        for k, v in raw_overrides.items():
            if k in ALLOWED_OVERRIDE_KEYS and isinstance(v, int) and v >= 0:
                overrides[k] = v
    return plan_tier, overrides


def get_or_create_quota_ledger(
    storage: StorageBackend,
    family_id: str,
    *,
    date_ist: str | None = None,
) -> UsageQuotaLedgerV1:
    """Fetch or initialize today's UsageQuotaLedgerV1 for a family."""
    period = date_ist or current_date_ist()
    plan_tier, overrides = _resolve_plan_tier_and_overrides(storage, family_id)
    doc_key = _quota_doc_key(family_id, period)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], UsageQuotaLedgerV1]:
        if current is None:
            ledger = UsageQuotaLedgerV1(
                family_id=family_id,
                plan_tier=plan_tier,
                period_date_ist=period,
                builder_override_limits=overrides,
            )
        else:
            ledger = UsageQuotaLedgerV1.model_validate(current)
            ledger = ledger.model_copy(
                update={
                    "plan_tier": plan_tier,
                    "builder_override_limits": {
                        **overrides,
                        **ledger.builder_override_limits,
                    },
                }
            )
        return ledger.model_dump(mode="json"), ledger

    return storage.update_in_transaction("usage_quotas", doc_key, _updater)


def set_family_quota_override(
    storage: StorageBackend,
    family_id: str,
    *,
    plan_tier: PlanTier | None = None,
    override_limits: dict[str, int] | None = None,
    date_ist: str | None = None,
) -> UsageQuotaLedgerV1:
    """Persist Builder tier/override changes and apply immediately to today's ledger."""
    period = date_ist or current_date_ist()
    sanitized: dict[str, int] = {}
    if override_limits:
        for key, value in override_limits.items():
            if key not in ALLOWED_OVERRIDE_KEYS:
                raise HTTPException(
                    status_code=400,
                    detail={"code": "INVALID_OVERRIDE_KEY", "key": key},
                )
            if not isinstance(value, int) or value < 0:
                raise HTTPException(
                    status_code=400,
                    detail={"code": "INVALID_OVERRIDE_VALUE", "key": key},
                )
            sanitized[key] = value

    if plan_tier is not None:
        def _family_updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any]]:
            doc = dict(current or {"family_id": family_id})
            doc["plan_tier"] = plan_tier.value
            doc["updated_at"] = datetime.now(timezone.utc).isoformat()
            return doc, doc

        storage.update_in_transaction("families", family_id, _family_updater)

    if override_limits is not None:
        storage.put_global_state(
            _override_state_key(family_id),
            {
                "family_id": family_id,
                "override_limits": sanitized,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
        )

    existing_tier, existing_overrides = _resolve_plan_tier_and_overrides(storage, family_id)
    effective_tier = plan_tier if plan_tier is not None else existing_tier
    effective_overrides = sanitized if override_limits is not None else existing_overrides

    doc_key = _quota_doc_key(family_id, period)

    def _ledger_updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], UsageQuotaLedgerV1]:
        if current is None:
            ledger = UsageQuotaLedgerV1(
                family_id=family_id,
                plan_tier=effective_tier,
                period_date_ist=period,
                builder_override_limits=effective_overrides,
            )
        else:
            ledger = UsageQuotaLedgerV1.model_validate(current).model_copy(
                update={
                    "plan_tier": effective_tier,
                    "builder_override_limits": effective_overrides,
                }
            )
        return ledger.model_dump(mode="json"), ledger

    return storage.update_in_transaction("usage_quotas", doc_key, _ledger_updater)


def _normalize_ai_budget(
    current: dict[str, Any] | None,
    *,
    config: AppConfig,
    period: str,
) -> dict[str, Any]:
    default_ceiling = config.daily_ai_spend_ceiling_micros
    if current is None:
        return {
            "date_ist": period,
            "daily_ai_spend_ceiling_micros": default_ceiling,
            "daily_ai_spend_micros": 0,
            "circuit_open": default_ceiling <= 0,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ceiling = int(current.get("daily_ai_spend_ceiling_micros", default_ceiling))
    stored_date = current.get("date_ist")
    spend = int(current.get("daily_ai_spend_micros", 0)) if stored_date == period else 0
    return {
        "date_ist": period,
        "daily_ai_spend_ceiling_micros": ceiling,
        "daily_ai_spend_micros": spend,
        "circuit_open": spend >= ceiling,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def get_ai_budget_state(
    storage: StorageBackend,
    *,
    config: AppConfig | None = None,
    date_ist: str | None = None,
) -> dict[str, Any]:
    cfg = config or get_config()
    period = date_ist or current_date_ist()
    current = storage.get_global_state(AI_BUDGET_DOC_KEY)
    return _normalize_ai_budget(current, config=cfg, period=period)


def is_circuit_open(
    storage: StorageBackend,
    *,
    config: AppConfig | None = None,
    date_ist: str | None = None,
) -> bool:
    """Return True when today's global AI spend has reached or exceeded the ceiling."""
    state = get_ai_budget_state(storage, config=config, date_ist=date_ist)
    return bool(state["circuit_open"])


def record_ai_spend(
    storage: StorageBackend,
    micros: int,
    *,
    config: AppConfig | None = None,
    date_ist: str | None = None,
) -> dict[str, Any]:
    """Transactionally add AI spend micros and trip the circuit-breaker at ceiling."""
    if micros < 0:
        raise ValueError("AI spend micros must be non-negative")
    cfg = config or get_config()
    period = date_ist or current_date_ist()

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any]]:
        state = _normalize_ai_budget(current, config=cfg, period=period)
        state["daily_ai_spend_micros"] += micros
        state["circuit_open"] = (
            state["daily_ai_spend_micros"] >= state["daily_ai_spend_ceiling_micros"]
        )
        return state, dict(state)

    return storage.update_in_transaction("global_state", AI_BUDGET_DOC_KEY, _updater)


def set_ai_budget_ceiling(
    storage: StorageBackend,
    ceiling_micros: int,
    *,
    reset_spend: bool = False,
    config: AppConfig | None = None,
    date_ist: str | None = None,
) -> dict[str, Any]:
    """Set the global daily AI spend ceiling and optionally reset today's spend."""
    if ceiling_micros < 0:
        raise ValueError("ceiling_micros must be non-negative")
    cfg = config or get_config()
    period = date_ist or current_date_ist()

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any]]:
        state = _normalize_ai_budget(current, config=cfg, period=period)
        state["daily_ai_spend_ceiling_micros"] = ceiling_micros
        if reset_spend:
            state["daily_ai_spend_micros"] = 0
        state["circuit_open"] = (
            state["daily_ai_spend_micros"] >= state["daily_ai_spend_ceiling_micros"]
        )
        return state, dict(state)

    return storage.update_in_transaction("global_state", AI_BUDGET_DOC_KEY, _updater)


def check_and_consume_quota(
    storage: StorageBackend,
    family_id: str,
    *,
    live_voice_sec: int = 0,
    book_uploads: int = 0,
    book_pages: int = 0,
    custom_packs: int = 0,
    tts_chars: int = 0,
    ai_cost_micros: int = 0,
    config: AppConfig | None = None,
    date_ist: str | None = None,
) -> UsageQuotaLedgerV1:
    """Atomically verify tier quotas & global AI circuit breaker, then consume usage."""
    if any(
        val < 0
        for val in (
            live_voice_sec,
            book_uploads,
            book_pages,
            custom_packs,
            tts_chars,
            ai_cost_micros,
        )
    ):
        raise ValueError("Quota consumption amounts must be non-negative")

    cfg = config or get_config()
    period = date_ist or current_date_ist()

    if ai_cost_micros > 0 and is_circuit_open(storage, config=cfg, date_ist=period):
        record_429("global_ai_circuit_breaker")
        raise HTTPException(
            status_code=429,
            detail={
                "code": "AI_CIRCUIT_BREAKER_OPEN",
                "message": "Global daily AI spend ceiling reached; fallback mode active.",
            },
            headers={"Retry-After": "3600"},
        )

    plan_tier, overrides = _resolve_plan_tier_and_overrides(storage, family_id)
    doc_key = _quota_doc_key(family_id, period)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], UsageQuotaLedgerV1]:
        if current is None:
            ledger = UsageQuotaLedgerV1(
                family_id=family_id,
                plan_tier=plan_tier,
                period_date_ist=period,
                builder_override_limits=overrides,
            )
        else:
            ledger = UsageQuotaLedgerV1.model_validate(current).model_copy(
                update={"plan_tier": plan_tier}
            )
            if overrides and not ledger.builder_override_limits:
                ledger = ledger.model_copy(update={"builder_override_limits": overrides})

        limits = get_effective_limits(ledger)

        checks = (
            ("live_voice_sec_daily", ledger.live_voice_sec_used + live_voice_sec, live_voice_sec),
            ("book_uploads_daily", ledger.book_uploads_today + book_uploads, book_uploads),
            ("book_pages_max", book_pages, book_pages),
            (
                "custom_packs_daily",
                ledger.custom_packs_generated_today + custom_packs,
                custom_packs,
            ),
        )
        for metric_key, projected, delta in checks:
            if delta > 0 and projected > limits[metric_key]:
                record_429(f"quota:{metric_key}")
                raise HTTPException(
                    status_code=429,
                    detail={
                        "code": "QUOTA_EXCEEDED",
                        "quota_key": metric_key,
                        "limit": limits[metric_key],
                        "plan_tier": ledger.plan_tier.value,
                    },
                    headers={"Retry-After": "3600"},
                )

        updated = ledger.model_copy(
            update={
                "live_voice_sec_used": ledger.live_voice_sec_used + live_voice_sec,
                "book_uploads_today": ledger.book_uploads_today + book_uploads,
                "book_pages_processed": ledger.book_pages_processed + book_pages,
                "custom_packs_generated_today": (
                    ledger.custom_packs_generated_today + custom_packs
                ),
                "tts_chars_used": ledger.tts_chars_used + tts_chars,
                "estimated_ai_cost_micros": ledger.estimated_ai_cost_micros + ai_cost_micros,
            }
        )
        return updated.model_dump(mode="json"), updated

    updated_ledger = storage.update_in_transaction("usage_quotas", doc_key, _updater)

    if ai_cost_micros > 0:
        record_ai_spend(storage, ai_cost_micros, config=cfg, date_ist=period)

    return updated_ledger
