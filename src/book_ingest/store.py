"""Thread-safe in-memory store for book ingestion jobs and TTL concept cards."""

from __future__ import annotations

import threading
from datetime import datetime, timezone

from src.contracts.models import BookIngestionJobV1, ConceptCardV1, IngestionStatus


class BookIngestStore:
    """Thread-safe per-family registry for ingestion jobs and concept cards."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._jobs: dict[tuple[str, str], BookIngestionJobV1] = {}
        self._cards: dict[tuple[str, str], ConceptCardV1] = {}

    def save_job(self, job: BookIngestionJobV1) -> BookIngestionJobV1:
        with self._lock:
            self._jobs[(job.family_id, job.job_id)] = job.model_copy(deep=True)
            return job.model_copy(deep=True)

    def get_job(self, family_id: str, job_id: str) -> BookIngestionJobV1 | None:
        with self._lock:
            job = self._jobs.get((family_id, job_id))
            return job.model_copy(deep=True) if job is not None else None

    def save_card(self, card: ConceptCardV1) -> ConceptCardV1:
        with self._lock:
            self._cards[(card.family_id, card.card_id)] = card.model_copy(deep=True)
            return card.model_copy(deep=True)

    def get_card(self, family_id: str, card_id: str) -> ConceptCardV1 | None:
        with self._lock:
            card = self._cards.get((family_id, card_id))
            return card.model_copy(deep=True) if card is not None else None

    def list_cards(
        self,
        family_id: str,
        *,
        include_expired: bool = False,
    ) -> list[ConceptCardV1]:
        now = datetime.now(timezone.utc)
        with self._lock:
            results: list[ConceptCardV1] = []
            for (fid, _), card in self._cards.items():
                if fid != family_id or card.status == IngestionStatus.DELETED:
                    continue
                if not include_expired and card.expires_at <= now:
                    continue
                results.append(card.model_copy(deep=True))
        results.sort(key=lambda c: c.expires_at, reverse=True)
        return results

    def delete_card(self, family_id: str, card_id: str) -> bool:
        with self._lock:
            return self._cards.pop((family_id, card_id), None) is not None


_DEFAULT_STORE = BookIngestStore()


def get_book_ingest_store() -> BookIngestStore:
    """Return the active module-level BookIngestStore."""
    return _DEFAULT_STORE


def set_book_ingest_store(store: BookIngestStore) -> None:
    """Replace the active module-level BookIngestStore (for wiring or tests)."""
    global _DEFAULT_STORE
    _DEFAULT_STORE = store
