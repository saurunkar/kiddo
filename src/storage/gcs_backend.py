"""Durable least-privilege GCS JSON state backend with optimistic concurrency (CAS)."""

from __future__ import annotations

import copy
import json
import random
import threading
import time
from collections.abc import Callable
from typing import Any, TypeVar
from urllib.parse import quote, unquote

from src.storage.repository import (
    COLLECTIONS,
    StorageBackend,
    _CHILD_SCOPED_COLLECTIONS,
    _FAMILY_SCOPED_COLLECTIONS,
)

T = TypeVar("T")

DEFAULT_MAX_CAS_RETRIES = 8


def _validate_collection_and_id(collection: str, doc_id: str) -> str:
    if collection not in COLLECTIONS:
        raise ValueError(f"Unknown storage collection: {collection!r}")
    if not isinstance(doc_id, str) or not doc_id.strip():
        raise ValueError("doc_id must be a non-empty string")
    if "\x00" in doc_id or "\r" in doc_id or "\n" in doc_id or ".." in doc_id or "\\" in doc_id:
        raise ValueError(f"Invalid characters in storage doc_id: {doc_id!r}")
    # Preserve standard characters (alphanumeric, ':', '-', '_', '.') so object keys match
    # gs://<bucket>/collections/{collection}/{doc_id}.json directly while escaping '/'.
    safe_id = quote(doc_id, safe="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:-_.@")
    return f"collections/{collection}/{safe_id}.json"


def _doc_id_from_blob_name(collection: str, blob_name: str) -> str | None:
    prefix = f"collections/{collection}/"
    if not blob_name.startswith(prefix) or not blob_name.endswith(".json"):
        return None
    encoded_id = blob_name[len(prefix) : -len(".json")]
    if not encoded_id:
        return None
    return unquote(encoded_id)


def _is_not_found(exc: BaseException) -> bool:
    code = getattr(exc, "code", None)
    if code == 404:
        return True
    return exc.__class__.__name__ == "NotFound"


def _is_precondition_failed(exc: BaseException) -> bool:
    code = getattr(exc, "code", None)
    if code == 412:
        return True
    return exc.__class__.__name__ == "PreconditionFailed"


class GcsAtomicStorageBackend(StorageBackend):
    """Stores JSON state under gs://{state_bucket}/collections/{collection}/{doc_id}.json.

    Uses GCS object generations (`if_generation_match=0` on create and
    `if_generation_match=gen` on update/delete) with bounded retry loops on
    HTTP 412 PreconditionFailed for atomic single-document transactions.
    """

    def __init__(
        self,
        bucket_name: str,
        project: str | None = None,
        *,
        client: Any | None = None,
        max_retries: int = DEFAULT_MAX_CAS_RETRIES,
    ) -> None:
        if not bucket_name or not bucket_name.strip():
            raise ValueError("bucket_name must be non-empty for GcsAtomicStorageBackend")
        if max_retries < 0:
            raise ValueError("max_retries must be >= 0")

        if client is None:
            from google.cloud import storage  # Lazy import so offline tests need no credentials

            client = storage.Client(project=project)

        self._bucket_name = bucket_name.strip()
        self._client = client
        self._bucket = client.bucket(self._bucket_name)
        self._max_retries = max_retries
        self._lock = threading.RLock()

    @property
    def bucket_name(self) -> str:
        return self._bucket_name

    def _serialize(self, data: dict[str, Any]) -> bytes:
        return json.dumps(
            data,
            separators=(",", ":"),
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")

    def _deserialize(self, raw: bytes | str) -> dict[str, Any]:
        text = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else raw
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Stored GCS state payload is not a JSON object")
        return parsed

    def get_doc(self, collection: str, doc_id: str) -> dict[str, Any] | None:
        blob_name = _validate_collection_and_id(collection, doc_id)
        blob = self._bucket.blob(blob_name)
        try:
            raw = blob.download_as_bytes()
        except Exception as exc:
            if _is_not_found(exc):
                return None
            raise
        return copy.deepcopy(self._deserialize(raw))

    def put_doc(self, collection: str, doc_id: str, data: dict[str, Any]) -> None:
        blob_name = _validate_collection_and_id(collection, doc_id)
        blob = self._bucket.blob(blob_name)
        payload = self._serialize(copy.deepcopy(data))
        blob.upload_from_string(payload, content_type="application/json")

    def delete_doc(self, collection: str, doc_id: str) -> bool:
        blob_name = _validate_collection_and_id(collection, doc_id)
        blob = self._bucket.blob(blob_name)
        try:
            blob.delete()
            return True
        except Exception as exc:
            if _is_not_found(exc):
                return False
            raise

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
        if collection not in COLLECTIONS:
            raise ValueError(f"Unknown storage collection: {collection!r}")
        prefix = f"collections/{collection}/"
        results: list[tuple[str, dict[str, Any]]] = []
        for blob in self._client.list_blobs(self._bucket, prefix=prefix):
            doc_id = _doc_id_from_blob_name(collection, blob.name)
            if doc_id is None:
                continue
            try:
                raw = blob.download_as_bytes()
            except Exception as exc:
                if _is_not_found(exc):
                    continue
                raise
            doc = self._deserialize(raw)
            if filters and any(doc.get(k) != v for k, v in filters.items()):
                continue
            results.append((doc_id, copy.deepcopy(doc)))
        return results

    def update_in_transaction(
        self,
        collection: str,
        doc_id: str,
        updater: Callable[[dict[str, Any] | None], tuple[dict[str, Any] | None, T]],
    ) -> T:
        blob_name = _validate_collection_and_id(collection, doc_id)
        last_conflict: BaseException | None = None

        for attempt in range(self._max_retries + 1):
            try:
                existing = self._bucket.get_blob(blob_name)
                if existing is None:
                    gen = 0
                    current: dict[str, Any] | None = None
                else:
                    gen = int(existing.generation)
                    raw = existing.download_as_bytes(if_generation_match=gen)
                    current = self._deserialize(raw)

                snapshot = copy.deepcopy(current) if current is not None else None
                new_doc, result = updater(snapshot)

                if new_doc is None:
                    if gen != 0 and existing is not None:
                        existing.delete(if_generation_match=gen)
                    return result

                payload = self._serialize(copy.deepcopy(new_doc))
                target = self._bucket.blob(blob_name)
                target.upload_from_string(
                    payload,
                    content_type="application/json",
                    if_generation_match=gen,
                )
                return result
            except Exception as exc:
                if _is_precondition_failed(exc) or _is_not_found(exc):
                    last_conflict = exc
                    if attempt < self._max_retries:
                        backoff = min(0.002 * (2**attempt), 0.05) + random.uniform(0.0, 0.002)
                        time.sleep(backoff)
                        continue
                raise

        assert last_conflict is not None  # pragma: no cover
        raise last_conflict

    def run_transaction(self, fn: Callable[[], T]) -> T:
        with self._lock:
            return fn()

    def delete_child_cascade(self, family_id: str, child_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        for collection in _CHILD_SCOPED_COLLECTIONS:
            matches = self.list_items(
                collection,
                filters={"family_id": family_id, "child_id": child_id},
            )
            deleted = 0
            for doc_id, _ in matches:
                if self.delete_doc(collection, doc_id):
                    deleted += 1
            counts[collection] = deleted

        # Also clean up child-scoped timer leases in global_state.
        lease_prefix = f"timer_lease:{family_id}:{child_id}:"
        for doc_id, doc in self.list_items("global_state"):
            if doc_id.startswith(lease_prefix) or (
                doc.get("family_id") == family_id and doc.get("child_id") == child_id
            ):
                self.delete_doc("global_state", doc_id)
        return counts

    def delete_family_cascade(self, family_id: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        for collection in _FAMILY_SCOPED_COLLECTIONS:
            deleted = 0
            for doc_id, doc in self.list_items(collection):
                if (
                    doc.get("family_id") == family_id
                    or (collection == "families" and doc_id == family_id)
                    or (collection == "totp_enrollments" and doc_id == family_id)
                ):
                    if self.delete_doc(collection, doc_id):
                        deleted += 1
            counts[collection] = deleted

        gs_deleted = 0
        for doc_id, doc in self.list_items("global_state"):
            if (
                doc.get("family_id") == family_id
                or doc_id.endswith(f":{family_id}")
                or f":{family_id}:" in doc_id
            ):
                if self.delete_doc("global_state", doc_id):
                    gs_deleted += 1
        counts["global_state"] = gs_deleted
        return counts
