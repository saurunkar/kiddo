"""Quotas, rate limiting, metrics, and PII-free telemetry package."""

from src.quotas.metrics import (
    get_metrics_snapshot,
    record_429,
    record_auth_anomaly,
    reset_metrics_for_tests,
)
from src.quotas.quota_service import (
    ALLOWED_OVERRIDE_KEYS,
    PLAN_TIER_LIMITS,
    check_and_consume_quota,
    current_date_ist,
    get_ai_budget_state,
    get_effective_limits,
    get_or_create_quota_ledger,
    is_circuit_open,
    record_ai_spend,
    set_ai_budget_ceiling,
    set_family_quota_override,
)
from src.quotas.rate_limiter import (
    DEFAULT_POLICIES,
    SlidingWindowRateLimiter,
    check_rate_limit,
    get_rate_limiter,
    reset_rate_limiter_for_tests,
)
from src.quotas.telemetry import emit_telemetry

__all__ = [
    "ALLOWED_OVERRIDE_KEYS",
    "DEFAULT_POLICIES",
    "PLAN_TIER_LIMITS",
    "SlidingWindowRateLimiter",
    "check_and_consume_quota",
    "check_rate_limit",
    "current_date_ist",
    "emit_telemetry",
    "get_ai_budget_state",
    "get_effective_limits",
    "get_metrics_snapshot",
    "get_or_create_quota_ledger",
    "get_rate_limiter",
    "is_circuit_open",
    "record_429",
    "record_ai_spend",
    "record_auth_anomaly",
    "reset_metrics_for_tests",
    "reset_rate_limiter_for_tests",
    "set_ai_budget_ceiling",
    "set_family_quota_override",
]
