"""Application configuration loaded exclusively from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


def _csv_set(raw: str) -> frozenset[str]:
    return frozenset(item.strip() for item in raw.split(",") if item.strip())


@dataclass(frozen=True)
class AppConfig:
    """Immutable runtime settings for Mama Educator services."""

    env: str = field(default_factory=lambda: os.getenv("MAMA_ENV", "prod"))
    service_role: str = field(default_factory=lambda: os.getenv("SERVICE_ROLE", "all"))
    service_name: str = field(default_factory=lambda: os.getenv("OTEL_SERVICE_NAME", "mama-api"))
    gcp_project: str = field(default_factory=lambda: os.getenv("GCP_PROJECT", "geminisprints26pnq-4819"))
    gcp_region: str = field(default_factory=lambda: os.getenv("GCP_REGION", "asia-south1"))
    vertex_ai_location: str = field(default_factory=lambda: os.getenv("VERTEX_AI_LOCATION", "global"))
    assets_bucket: str = field(
        default_factory=lambda: os.getenv("MAMA_ASSETS_BUCKET", "mama-assets-geminisprints26pnq-4819")
    )
    state_bucket: str = field(
        default_factory=lambda: os.getenv("MAMA_STATE_BUCKET", "mama-state-geminisprints26pnq-4819")
    )
    cookie_secret: str = field(default_factory=lambda: os.getenv("MAMA_COOKIE_SECRET", ""))
    web_client_id: str = field(default_factory=lambda: os.getenv("WEB_CLIENT_ID", ""))
    builder_allowed_principals: frozenset[str] = field(
        default_factory=lambda: _csv_set(os.getenv("BUILDER_ALLOWED_PRINCIPALS", ""))
    )
    storage_backend: str = field(default_factory=lambda: os.getenv("STORAGE_BACKEND", "memory"))
    daily_ai_spend_ceiling_micros: int = field(
        default_factory=lambda: int(os.getenv("DAILY_AI_SPEND_CEILING_MICROS", "50000000"))
    )
    enable_live_ai: bool = field(
        default_factory=lambda: os.getenv("ENABLE_LIVE_AI", "false").lower() == "true"
    )
    require_totp_for_paid_ai: bool = field(
        default_factory=lambda: os.getenv("REQUIRE_TOTP_FOR_PAID_AI", "true").lower() == "true"
    )
    catalog_dir: str = field(default_factory=lambda: os.getenv("EVERGREEN_CATALOG_DIR", "catalog/evergreen_v1"))
    kms_key_name: str = field(default_factory=lambda: os.getenv("KMS_KEY_NAME", ""))
    parent_agent_url: str = field(default_factory=lambda: os.getenv("PARENT_AGENT_URL", ""))
    worker_url: str = field(default_factory=lambda: os.getenv("WORKER_URL", ""))
    cloud_tasks_enabled: bool = field(
        default_factory=lambda: os.getenv("CLOUD_TASKS_ENABLED", "false").lower() == "true"
    )
    cloud_tasks_queue: str = field(
        default_factory=lambda: os.getenv("CLOUD_TASKS_QUEUE", "mama-pack-jobs")
    )
    require_internal_oidc: bool = field(
        default_factory=lambda: os.getenv("REQUIRE_INTERNAL_OIDC", "false").lower() == "true"
    )


def get_config() -> AppConfig:
    """Return a fresh AppConfig snapshot reflecting current environment variables."""
    return AppConfig()
