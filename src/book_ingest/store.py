"""Durable storage-backed registry for book ingestion jobs and TTL concept cards."""

from __future__ import annotations

import threading
from datetime import datetime, timezone

from src.contracts.models import BookIngestionJobV1, ConceptCardV1, IngestionStatus
from src.storage.repository import StorageBackend, get_storage


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


class BookIngestStore:
    """Thread-safe per-family registry persisted via get_storage() (`concept_cards` & `book_jobs`)."""

    def __init__(self, backend: StorageBackend | None = None) -> None:
        self._lock = threading.RLock()
        self._explicit_backend = backend

    def _storage(self) -> StorageBackend:
        return self._explicit_backend if self._explicit_backend is not None else get_storage()

    @staticmethod
    def _job_doc_key(family_id: str, job_id: str) -> str:
        return f"{family_id}:{job_id}"

    def save_job(self, job: BookIngestionJobV1) -> BookIngestionJobV1:
        snapshot = job.model_copy(deep=True)
        with self._lock:
            self._storage().put_book_job(
                self._job_doc_key(snapshot.family_id, snapshot.job_id),
                snapshot.model_dump(mode="json"),
            )
        return snapshot

    def get_job(self, family_id: str, job_id: str) -> BookIngestionJobV1 | None:
        with self._lock:
            doc = self._storage().get_book_job(self._job_doc_key(family_id, job_id))
            if doc is None or doc.get("family_id") != family_id:
                return None
            return BookIngestionJobV1.model_validate(doc)

    def save_card(self, card: ConceptCardV1) -> ConceptCardV1:
        snapshot = card.model_copy(deep=True)
        with self._lock:
            self._storage().put_concept_card(
                snapshot.card_id,
                snapshot.model_dump(mode="json"),
            )
        return snapshot

    def get_card(
        self,
        family_id: str,
        card_id: str,
        *,
        include_expired: bool = False,
    ) -> ConceptCardV1 | None:
        now = datetime.now(timezone.utc)
        with self._lock:
            doc = self._storage().get_concept_card(card_id)
            if doc is None or doc.get("family_id") != family_id:
                return None
            card = ConceptCardV1.model_validate(doc)
            if card.status == IngestionStatus.DELETED:
                return None
            if not include_expired and _as_utc(card.expires_at) <= now:
                return None
            return card

    def list_cards(
        self,
        family_id: str,
        *,
        include_expired: bool = False,
    ) -> list[ConceptCardV1]:
        now = datetime.now(timezone.utc)
        with self._lock:
            raw_docs = self._storage().list_concept_cards(family_id)
            results: list[ConceptCardV1] = []
            for doc in raw_docs:
                try:
                    card = ConceptCardV1.model_validate(doc)
                except Exception:
                    continue
                if card.family_id != family_id or card.status == IngestionStatus.DELETED:
                    continue
                if not include_expired and _as_utc(card.expires_at) <= now:
                    continue
                results.append(card)
        results.sort(key=lambda c: _as_utc(c.expires_at), reverse=True)
        return results

    def delete_card(self, family_id: str, card_id: str) -> bool:
        with self._lock:
            storage = self._storage()
            existing = storage.get_concept_card(card_id)
            if existing is None or existing.get("family_id") != family_id:
                return False
            return storage.delete_doc("concept_cards", card_id)


_DEFAULT_STORE = BookIngestStore()


def get_book_ingest_store() -> BookIngestStore:
    """Return the active module-level BookIngestStore."""
    return _DEFAULT_STORE


def set_book_ingest_store(store: BookIngestStore) -> None:
    """Replace the active module-level BookIngestStore (for wiring or tests)."""
    global _DEFAULT_STORE
    _DEFAULT_STORE = store
