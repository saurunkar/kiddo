"""Thread-safe storage repository protocol, InMemory and Firestore backends."""

from __future__ import annotations

import copy
import threading
from abc import ABC, abstractmethod
from collections.abc import Callable
from typing import Any, TypeVar

from src.config import AppConfig, get_config

T = TypeVar("T")

COLLECTIONS: tuple[str, ...] = (
    "families",
    "children",
    "consents",
    "totp_enrollments",
    "parent_sessions",
    "timer_ledgers",
    "usage_quotas",
    "telemetry_events",
    "concept_cards",
    "book_jobs",
    "daily_packs",
    "parent_audit_events",
    "quarantine_items",
    "global_state",
)

_CHILD_SCOPED_COLLECTIONS: tuple[str, ...] = (
    "children",
    "timer_ledgers",
    "telemetry_events",
    "daily_packs",
    "quarantine_items",
)

_FAMILY_SCOPED_COLLECTIONS: tuple[str, ...] = (
    "families",
    "children",
    "consents",
    "totp_enrollments",
    "parent_sessions",
    "timer_ledgers",
    "usage_quotas",
    "telemetry_events",
    "concept_cards",
    "book_jobs",
    "daily_packs",
    "parent_audit_events",
    "quarantine_items",
)


class StorageBackend(ABC):
    """Abstract storage repository covering all Mama domain collections."""

    @abstractmethod
    def get_doc(self, collection: str, doc_id: str) -> dict[str, Any] | None:
        """Return a document copy by collection and ID, or None if missing."""

    @abstractmethod
    def put_doc(self, collection: str, doc_id: str, data: dict[str, Any]) -> None:
        """Write or overwrite a document by collection and ID."""

    @abstractmethod
    def delete_doc(self, collection: str, doc_id: str) -> bool:
        """Delete a document; return True if a document was deleted."""

    @abstractmethod
    def list_docs(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """List documents in a collection matching optional equality filters."""

    @abstractmethod
    def list_items(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[tuple[str, dict[str, Any]]]:
        """List (doc_id, data) pairs matching optional equality filters."""

    @abstractmethod
    def update_in_transaction(
        self,
        collection: str,
        doc_id: str,
        updater: Callable[[dict[str, Any] | None], tuple[dict[str, Any] | None, T]],
    ) -> T:
        """Atomically read, transform, and persist (or delete if None) one document."""

    @abstractmethod
    def run_transaction(self, fn: Callable[[], T]) -> T:
        """Execute a multi-collection critical section atomically where supported."""

    @abstractmethod
    def delete_child_cascade(self, family_id: str, child_id: str) -> dict[str, int]:
        """Cascade-delete a single child profile and all child-scoped records."""

    @abstractmethod
    def delete_family_cascade(self, family_id: str) -> dict[str, int]:
        """Cascade-delete a family tenant and all tenant-scoped records."""

    # ------------------------------------------------------------------
    # Convenience collection helpers
    # ------------------------------------------------------------------

    def get_family(self, family_id: str) -> dict[str, Any] | None:
        return self.get_doc("families", family_id)

    def put_family(self, family_id: str, data: dict[str, Any]) -> None:
        self.put_doc("families", family_id, data)

    def list_families(self) -> list[dict[str, Any]]:
        return self.list_docs("families")

    def get_child(self, child_id: str) -> dict[str, Any] | None:
        return self.get_doc("children", child_id)

    def put_child(self, child_id: str, data: dict[str, Any]) -> None:
        self.put_doc("children", child_id, data)

    def list_children(self, family_id: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "children",
            filters={"family_id": family_id} if family_id is not None else None,
        )

    def get_consent(self, consent_id: str) -> dict[str, Any] | None:
        return self.get_doc("consents", consent_id)

    def put_consent(self, consent_id: str, data: dict[str, Any]) -> None:
        self.put_doc("consents", consent_id, data)

    def list_consents(self, family_id: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "consents",
            filters={"family_id": family_id} if family_id is not None else None,
        )

    def get_totp_enrollment(self, family_id: str) -> dict[str, Any] | None:
        return self.get_doc("totp_enrollments", family_id)

    def put_totp_enrollment(self, family_id: str, data: dict[str, Any]) -> None:
        self.put_doc("totp_enrollments", family_id, data)

    def get_parent_session(self, family_id: str, session_id: str) -> dict[str, Any] | None:
        return self.get_doc("parent_sessions", f"{family_id}:{session_id}")

    def put_parent_session(self, family_id: str, session_id: str, data: dict[str, Any]) -> None:
        self.put_doc("parent_sessions", f"{family_id}:{session_id}", data)

    def list_parent_sessions(self, family_id: str) -> list[dict[str, Any]]:
        return self.list_docs("parent_sessions", filters={"family_id": family_id})

    def get_timer_ledger(self, ledger_key: str) -> dict[str, Any] | None:
        return self.get_doc("timer_ledgers", ledger_key)

    def put_timer_ledger(self, ledger_key: str, data: dict[str, Any]) -> None:
        self.put_doc("timer_ledgers", ledger_key, data)

    def get_usage_quota(self, quota_key: str) -> dict[str, Any] | None:
        return self.get_doc("usage_quotas", quota_key)

    def put_usage_quota(self, quota_key: str, data: dict[str, Any]) -> None:
        self.put_doc("usage_quotas", quota_key, data)

    def list_usage_quotas(self, period_date_ist: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "usage_quotas",
            filters={"period_date_ist": period_date_ist} if period_date_ist is not None else None,
        )

    def append_telemetry_event(self, event_id: str, data: dict[str, Any]) -> None:
        self.put_doc("telemetry_events", event_id, data)

    def list_telemetry_events(self, family_id: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "telemetry_events",
            filters={"family_id": family_id} if family_id is not None else None,
        )

    def get_concept_card(self, card_id: str) -> dict[str, Any] | None:
        return self.get_doc("concept_cards", card_id)

    def put_concept_card(self, card_id: str, data: dict[str, Any]) -> None:
        self.put_doc("concept_cards", card_id, data)

    def list_concept_cards(self, family_id: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "concept_cards",
            filters={"family_id": family_id} if family_id is not None else None,
        )

    def get_book_job(self, job_key: str) -> dict[str, Any] | None:
        return self.get_doc("book_jobs", job_key)

    def put_book_job(self, job_key: str, data: dict[str, Any]) -> None:
        self.put_doc("book_jobs", job_key, data)

    def list_book_jobs(self, family_id: str | None = None) -> list[dict[str, Any]]:
        return self.list_docs(
            "book_jobs",
            filters={"family_id": family_id} if family_id is not None else None,
        )

    def get_daily_pack(self, pack_id: str) -> dict[str, Any] | None:
        return self.get_doc("daily_packs", pack_id)

    def put_daily_pack(self, pack_id: str, data: dict[str, Any]) -> None:
        self.put_doc("daily_packs", pack_id, data)

    def append_parent_audit_event(self, event_key: str, data: dict[str, Any]) -> None:
        self.put_doc("parent_audit_events", event_key, data)

    def get_quarantine_item(self, item_id: str) -> dict[str, Any] | None:
        return self.get_doc("quarantine_items", item_id)

    def put_quarantine_item(self, item_id: str, data: dict[str, Any]) -> None:
        self.put_doc("quarantine_items", item_id, data)

    def get_global_state(self, key: str) -> dict[str, Any] | None:
        return self.get_doc("global_state", key)

    def put_global_state(self, key: str, data: dict[str, Any]) -> None:
        self.put_doc("global_state", key, data)


def _validate_collection(collection: str) -> None:
    if collection not in COLLECTIONS:
        raise ValueError(f"Unknown storage collection: {collection!r}")


class InMemoryStorageBackend(StorageBackend):
    """Thread-safe in-memory backend with RLock transactional semantics."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._store: dict[str, dict[str, dict[str, Any]]] = {
            name: {} for name in COLLECTIONS
        }

    def get_doc(self, collection: str, doc_id: str) -> dict[str, Any] | None:
        _validate_collection(collection)
        with self._lock:
            doc = self._store[collection].get(doc_id)
            return copy.deepcopy(doc) if doc is not None else None

    def put_doc(self, collection: str, doc_id: str, data: dict[str, Any]) -> None:
        _validate_collection(collection)
        with self._lock:
            self._store[collection][doc_id] = copy.deepcopy(data)

    def delete_doc(self, collection: str, doc_id: str) -> bool:
        _validate_collection(collection)
        with self._lock:
            return self._store[collection].pop(doc_id, None) is not None

    def list_docs(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        return [data for _, data in self.list_items(collection, filters=filters)]

    def list_items(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[tuple[str, dict[str, Any]]]:
        _validate_collection(collection)
        with self._lock:
            items: list[tuple[str, dict[str, Any]]] = []
            for doc_id, doc in self._store[collection].items():
                if filters and any(doc.get(k) != v for k, v in filters.items()):
                    continue
                items.append((doc_id, copy.deepcopy(doc)))
            return items

    def update_in_transaction(
        self,
        collection: str,
        doc_id: str,
        updater: Callable[[dict[str, Any] | None], tuple[dict[str, Any] | None, T]],
    ) -> T:
        _validate_collection(collection)
        with self._lock:
            current = self._store[collection].get(doc_id)
            snapshot = copy.deepcopy(current) if current is not None else None
            new_doc, result = updater(snapshot)
            if new_doc is None:
                self._store[collection].pop(doc_id, None)
            else:
                self._store[collection][doc_id] = copy.deepcopy(new_doc)
            return result

    def run_transaction(self, fn: Callable[[], T]) -> T:
        with self._lock:
            return fn()

    def delete_child_cascade(self, family_id: str, child_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        with self._lock:
            for collection in _CHILD_SCOPED_COLLECTIONS:
                to_delete = [
                    doc_id
                    for doc_id, doc in self._store[collection].items()
                    if doc.get("family_id") == family_id and doc.get("child_id") == child_id
                ]
                for doc_id in to_delete:
                    del self._store[collection][doc_id]
                counts[collection] = len(to_delete)
            lease_prefix = f"timer_lease:{family_id}:{child_id}:"
            gs_child_keys = [
                doc_id
                for doc_id, doc in self._store["global_state"].items()
                if doc_id.startswith(lease_prefix)
                or (doc.get("family_id") == family_id and doc.get("child_id") == child_id)
            ]
            for doc_id in gs_child_keys:
                del self._store["global_state"][doc_id]
        return counts

    def delete_family_cascade(self, family_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        with self._lock:
            for collection in _FAMILY_SCOPED_COLLECTIONS:
                to_delete = [
                    doc_id
                    for doc_id, doc in self._store[collection].items()
                    if doc.get("family_id") == family_id
                    or (collection == "families" and doc_id == family_id)
                    or (collection == "totp_enrollments" and doc_id == family_id)
                ]
                for doc_id in to_delete:
                    del self._store[collection][doc_id]
                counts[collection] = len(to_delete)

            # Remove family-scoped global_state override/revocation/lease records
            gs_to_delete = [
                doc_id
                for doc_id, doc in self._store["global_state"].items()
                if doc.get("family_id") == family_id
                or doc_id.endswith(f":{family_id}")
                or f":{family_id}:" in doc_id
            ]
            for doc_id in gs_to_delete:
                del self._store["global_state"][doc_id]
            counts["global_state"] = len(gs_to_delete)
        return counts


class FirestoreStorageBackend(StorageBackend):
    """Production GCP Firestore backend pinned to (default) in asia-south1."""

    def __init__(self, project: str, database: str = "(default)") -> None:
        from google.cloud import firestore  # Imported lazily to avoid test-time GCP coupling

        self._firestore = firestore
        self._client = firestore.Client(project=project, database=database)
        self._lock = threading.RLock()

    def get_doc(self, collection: str, doc_id: str) -> dict[str, Any] | None:
        _validate_collection(collection)
        snap = self._client.collection(collection).document(doc_id).get()
        if not snap.exists:
            return None
        data = snap.to_dict()
        return copy.deepcopy(data) if data is not None else None

    def put_doc(self, collection: str, doc_id: str, data: dict[str, Any]) -> None:
        _validate_collection(collection)
        self._client.collection(collection).document(doc_id).set(copy.deepcopy(data))

    def delete_doc(self, collection: str, doc_id: str) -> bool:
        _validate_collection(collection)
        ref = self._client.collection(collection).document(doc_id)
        snap = ref.get()
        if not snap.exists:
            return False
        ref.delete()
        return True

    def list_docs(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        return [data for _, data in self.list_items(collection, filters=filters)]

    def list_items(
        self,
        collection: str,
        *,
        filters: dict[str, Any] | None = None,
    ) -> list[tuple[str, dict[str, Any]]]:
        _validate_collection(collection)
        query: Any = self._client.collection(collection)
        if filters:
            for key, value in filters.items():
                query = query.where(key, "==", value)
        results: list[tuple[str, dict[str, Any]]] = []
        for snap in query.stream():
            data = snap.to_dict()
            if data is not None:
                results.append((snap.id, copy.deepcopy(data)))
        return results

    def update_in_transaction(
        self,
        collection: str,
        doc_id: str,
        updater: Callable[[dict[str, Any] | None], tuple[dict[str, Any] | None, T]],
    ) -> T:
        _validate_collection(collection)
        ref = self._client.collection(collection).document(doc_id)
        tx = self._client.transaction()

        @self._firestore.transactional
        def _txn(transaction: Any) -> T:
            snap = ref.get(transaction=transaction)
            current = copy.deepcopy(snap.to_dict()) if snap.exists else None
            new_doc, result = updater(current)
            if new_doc is None:
                transaction.delete(ref)
            else:
                transaction.set(ref, copy.deepcopy(new_doc))
            return result

        return _txn(tx)

    def run_transaction(self, fn: Callable[[], T]) -> T:
        with self._lock:
            return fn()

    def _batch_delete(self, doc_refs: list[Any]) -> int:
        deleted = 0
        for idx in range(0, len(doc_refs), 400):
            chunk = doc_refs[idx : idx + 400]
            batch = self._client.batch()
            for ref in chunk:
                batch.delete(ref)
            batch.commit()
            deleted += len(chunk)
        return deleted

    def delete_child_cascade(self, family_id: str, child_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        for collection in _CHILD_SCOPED_COLLECTIONS:
            query = (
                self._client.collection(collection)
                .where("family_id", "==", family_id)
                .where("child_id", "==", child_id)
            )
            refs = [snap.reference for snap in query.stream()]
            counts[collection] = self._batch_delete(refs)
        return counts

    def delete_family_cascade(self, family_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        for collection in _FAMILY_SCOPED_COLLECTIONS:
            query = self._client.collection(collection).where("family_id", "==", family_id)
            refs = [snap.reference for snap in query.stream()]
            if collection in ("families", "totp_enrollments"):
                direct_ref = self._client.collection(collection).document(family_id)
                if direct_ref.get().exists and all(r.id != family_id for r in refs):
                    refs.append(direct_ref)
            counts[collection] = self._batch_delete(refs)

        gs_query = self._client.collection("global_state").where("family_id", "==", family_id)
        gs_refs = [snap.reference for snap in gs_query.stream()]
        for prefix in ("quota_override", "tokens_valid_after"):
            ref = self._client.collection("global_state").document(f"{prefix}:{family_id}")
            if ref.get().exists and all(r.id != ref.id for r in gs_refs):
                gs_refs.append(ref)
        counts["global_state"] = self._batch_delete(gs_refs)
        return counts


_storage_lock = threading.Lock()
_storage_instance: StorageBackend | None = None


def get_storage(config: AppConfig | None = None) -> StorageBackend:
    """Return the configured singleton StorageBackend."""
    global _storage_instance
    with _storage_lock:
        if _storage_instance is None:
            cfg = config or get_config()
            backend_name = cfg.storage_backend.strip().lower()
            if backend_name == "gcs":
                from src.storage.gcs_backend import GcsAtomicStorageBackend

                _storage_instance = GcsAtomicStorageBackend(
                    bucket_name=cfg.state_bucket,
                    project=cfg.gcp_project,
                )
            elif backend_name == "firestore":
                _storage_instance = FirestoreStorageBackend(project=cfg.gcp_project)
            else:
                _storage_instance = InMemoryStorageBackend()
        return _storage_instance


def set_storage_for_tests(backend: StorageBackend | None) -> None:
    """Override or reset the singleton StorageBackend for tests."""
    global _storage_instance
    with _storage_lock:
        _storage_instance = backend
