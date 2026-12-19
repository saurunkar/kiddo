"""Thread-safe in-memory QuarantineStore for 1-tap parent review workflows."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from src.contracts.models import Verdict

QuarantineStatus = Literal["PENDING", "APPROVED", "REJECTED"]


class QuarantineItem(BaseModel):
    """Quarantined artifact awaiting or completing 1-tap parent review."""

    model_config = ConfigDict(extra="forbid")

    artifact_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    task_id: str = Field(min_length=1, max_length=128)
    pack_id: str = Field(min_length=1, max_length=128)
    scene_id: str | None = Field(default=None, max_length=128)
    verdict: Verdict
    reasons: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)
    status: QuarantineStatus = "PENDING"
    content_snapshot: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    reviewed_at: datetime | None = None


class QuarantineStore:
    """Thread-safe per-family quarantine registry."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._items: dict[tuple[str, str], QuarantineItem] = {}

    def put_item(
        self,
        family_id: str,
        artifact_id: str,
        *,
        task_id: str,
        pack_id: str,
        verdict: Verdict = Verdict.QUARANTINED,
        reasons: list[str] | None = None,
        confidence: float = 0.70,
        scene_id: str | None = None,
        content_snapshot: dict[str, Any] | None = None,
    ) -> QuarantineItem:
        """Insert or update a quarantined artifact scoped to family_id."""
        item = QuarantineItem(
            artifact_id=artifact_id,
            family_id=family_id,
            task_id=task_id,
            pack_id=pack_id,
            scene_id=scene_id,
            verdict=verdict,
            reasons=list(reasons or []),
            confidence=confidence,
            status="PENDING",
            content_snapshot=dict(content_snapshot or {}),
            created_at=datetime.now(timezone.utc),
        )
        with self._lock:
            self._items[(family_id, artifact_id)] = item
            return item.model_copy(deep=True)

    def get_item(self, family_id: str, artifact_id: str) -> QuarantineItem | None:
        """Fetch a single quarantined artifact within a family scope."""
        with self._lock:
            item = self._items.get((family_id, artifact_id))
            return item.model_copy(deep=True) if item is not None else None

    def list_for_family(
        self,
        family_id: str,
        *,
        status: QuarantineStatus | None = None,
    ) -> list[QuarantineItem]:
        """List quarantined items belonging to family_id (newest first)."""
        with self._lock:
            items = [
                item.model_copy(deep=True)
                for (fid, _), item in self._items.items()
                if fid == family_id and (status is None or item.status == status)
            ]
        items.sort(key=lambda item: item.created_at, reverse=True)
        return items

    def review_item(
        self,
        family_id: str,
        artifact_id: str,
        approve: bool,
    ) -> QuarantineItem | None:
        """Apply a 1-tap parent approve/reject decision for a quarantined item."""
        with self._lock:
            key = (family_id, artifact_id)
            item = self._items.get(key)
            if item is None:
                return None
            updated = item.model_copy(
                update={
                    "status": "APPROVED" if approve else "REJECTED",
                    "verdict": Verdict.APPROVED if approve else Verdict.REJECTED,
                    "reviewed_at": datetime.now(timezone.utc),
                },
                deep=True,
            )
            self._items[key] = updated
            return updated.model_copy(deep=True)


_DEFAULT_STORE = QuarantineStore()


def get_quarantine_store() -> QuarantineStore:
    """Return the active module-level QuarantineStore."""
    return _DEFAULT_STORE


def set_quarantine_store(store: QuarantineStore) -> None:
    """Replace the active module-level QuarantineStore (for wiring or tests)."""
    global _DEFAULT_STORE
    _DEFAULT_STORE = store
