"""PII-free operational telemetry emission."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from src.contracts.models import TelemetryEventV1
from src.storage.repository import StorageBackend, get_storage

logger = logging.getLogger("mama.telemetry")


def emit_telemetry(
    event_type: str,
    family_id: str,
    child_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    *,
    storage: StorageBackend | None = None,
) -> TelemetryEventV1:
    """Validate and persist a strictly PII-free TelemetryEventV1 record."""
    event = TelemetryEventV1(
        event_id=f"evt-{uuid.uuid4().hex}",
        family_id=family_id,
        child_id=child_id,
        event_type=event_type,
        timestamp_utc=datetime.now(timezone.utc),
        metadata=dict(metadata or {}),
    )
    backend = storage or get_storage()
    backend.append_telemetry_event(event.event_id, event.model_dump(mode="json"))
    logger.info(
        "telemetry_event event_type=%s family_id=%s child_id=%s",
        event.event_type,
        event.family_id,
        event.child_id or "",
    )
    return event
