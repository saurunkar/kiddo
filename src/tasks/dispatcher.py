"""Idempotent Cloud Tasks v2 REST dispatcher for closed-loop next-day pack planning.

Triggered non-blockingly when:
1. A child's daily session timer transitions into `LOCKED` (`src/timer/router.py`),
   pre-planning tomorrow's personalized `DailyPackV1` via `mama-curriculum-worker`.
2. A parent ingests a new book (`src/book_ingest/router.py`), refreshing active
   sibling packs with the newly extracted `ConceptCardV1` motifs.

Uses Cloud Tasks REST API v2 with `oidcToken` (`mama-api-sa`) when
`CLOUD_TASKS_ENABLED=true` and `WORKER_URL` is configured, and falls back
gracefully to in-process ADK planning in local/test environments.
"""

from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass
from typing import Any, Callable

import httpx

from src.book_ingest.store import get_book_ingest_store
from src.config import AppConfig, get_config
from src.contracts.models import ChildProfileV1
from src.storage.repository import StorageBackend, get_storage

logger = logging.getLogger("mama.tasks.dispatcher")

_SAFE_TASK_ID_RE = re.compile(r"[^A-Za-z0-9_-]+")

TaskTransportFn = Callable[[str, dict[str, Any], dict[str, str]], tuple[int, dict[str, Any]]]
_test_transport: TaskTransportFn | None = None


@dataclass(frozen=True)
class PackPlanningDispatchResult:
    """Outcome of scheduling or executing a background pack-planning job."""

    task_id: str
    dispatched_via: str  # "cloud_tasks" | "cloud_tasks_deduplicated" | "local_inline" | "skipped"
    worker_url: str
    status_code: int


def set_task_transport_for_tests(transport: TaskTransportFn | None) -> None:
    """Inject a mock HTTP transport `(url, json_body, headers) -> (status, body)` for tests."""
    global _test_transport
    _test_transport = transport


def _sanitize_task_id(raw_id: str) -> str:
    cleaned = _SAFE_TASK_ID_RE.sub("-", raw_id).strip("-")
    return (cleaned or "mama-pack-task")[:180]


def _cloud_tasks_enabled(config: AppConfig) -> bool:
    raw = os.getenv("CLOUD_TASKS_ENABLED")
    if raw is not None:
        return raw.strip().lower() in {"1", "true", "yes", "on"}
    return bool(getattr(config, "cloud_tasks_enabled", False))


def _resolve_worker_url(config: AppConfig) -> str:
    return (
        os.getenv("WORKER_URL", "").strip()
        or str(getattr(config, "worker_url", "") or "").strip()
    )


def _resolve_queue_name(config: AppConfig) -> str:
    return (
        os.getenv("CLOUD_TASKS_QUEUE", "").strip()
        or str(getattr(config, "cloud_tasks_queue", "") or "").strip()
        or "mama-pack-jobs"
    )


def _resolve_invoker_sa(config: AppConfig) -> str:
    explicit = os.getenv("CLOUD_TASKS_OIDC_SA_EMAIL", "").strip()
    if explicit:
        return explicit
    return f"mama-api-sa@{config.gcp_project}.iam.gserviceaccount.com"


def _fetch_gcp_access_token() -> str:
    import google.auth
    from google.auth.transport.requests import Request as GoogleAuthRequest

    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    if not creds.valid:
        creds.refresh(GoogleAuthRequest())
    return str(creds.token or "")


def _post_cloud_task(
    *,
    config: AppConfig,
    task_id: str,
    worker_url: str,
    payload: dict[str, Any],
    traceparent: str | None = None,
) -> PackPlanningDispatchResult:
    queue_name = _resolve_queue_name(config)
    parent = f"projects/{config.gcp_project}/locations/{config.gcp_region}/queues/{queue_name}"
    api_url = f"https://cloudtasks.googleapis.com/v2/{parent}/tasks"
    target_uri = f"{worker_url.rstrip('/')}/internal/worker/plan-pack"

    body_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    import base64

    http_headers: dict[str, str] = {"Content-Type": "application/json"}
    if traceparent:
        http_headers["traceparent"] = traceparent

    task_body: dict[str, Any] = {
        "task": {
            "name": f"{parent}/tasks/{task_id}",
            "httpRequest": {
                "httpMethod": "POST",
                "url": target_uri,
                "headers": http_headers,
                "body": base64.b64encode(body_bytes).decode("ascii"),
                "oidcToken": {
                    "serviceAccountEmail": _resolve_invoker_sa(config),
                    "audience": worker_url.rstrip("/"),
                },
            },
        }
    }

    if _test_transport is not None:
        status_code, _ = _test_transport(
            api_url,
            task_body,
            {"Authorization": "Bearer test-gcp-access-token"},
        )
    else:
        token = _fetch_gcp_access_token()
        with httpx.Client(timeout=5.0) as client:
            resp = client.post(
                api_url,
                json=task_body,
                headers={"Authorization": f"Bearer {token}"},
            )
            status_code = resp.status_code

    if status_code in (200, 201):
        return PackPlanningDispatchResult(
            task_id=task_id,
            dispatched_via="cloud_tasks",
            worker_url=target_uri,
            status_code=status_code,
        )
    if status_code == 409:
        # ALREADY_EXISTS -> idempotent deduplication succeeded!
        return PackPlanningDispatchResult(
            task_id=task_id,
            dispatched_via="cloud_tasks_deduplicated",
            worker_url=target_uri,
            status_code=409,
        )
    raise RuntimeError(f"Cloud Tasks API returned HTTP {status_code}")


def dispatch_next_day_pack_job(
    *,
    child: ChildProfileV1,
    date_ist: str,
    reason: str = "timer_locked",
    traceparent: str | None = None,
    config: AppConfig | None = None,
    storage: StorageBackend | None = None,
) -> PackPlanningDispatchResult:
    """Enqueue or run next-day ADK pack synthesis for a child profile.

    Never sends child `display_name` across task payloads (redacted to placeholder).
    """
    cfg = config or get_config()
    repo = storage or get_storage()
    next_day = min(180, child.curriculum_day_index + 1)
    task_id = _sanitize_task_id(
        f"plan-{child.family_id}-{child.child_id}-d{next_day:03d}-{date_ist}-{reason}"
    )

    # Scrub real display_name before serializing over task queue!
    redacted_child = child.model_copy(
        update={
            "display_name": "Child",
            "curriculum_day_index": next_day,
        }
    )
    cards = get_book_ingest_store().list_cards(child.family_id)
    worker_payload = {
        "child": redacted_child.model_dump(mode="json"),
        "concept_cards": [c.model_dump(mode="json") for c in cards[:6]],
        "date_ist": date_ist,
        "max_retries": 2,
        "use_live_model": bool(cfg.enable_live_ai),
    }

    worker_url = _resolve_worker_url(cfg)
    if _cloud_tasks_enabled(cfg) and worker_url:
        try:
            res = _post_cloud_task(
                config=cfg,
                task_id=task_id,
                worker_url=worker_url,
                payload=worker_payload,
                traceparent=traceparent,
            )
            logger.info(
                "pack_job_dispatched",
                extra={
                    "structured": {
                        "task_id": res.task_id,
                        "via": res.dispatched_via,
                        "child_id": child.child_id,
                        "reason": reason,
                    }
                },
            )
            return res
        except Exception as exc:
            logger.warning(
                "cloud_tasks_dispatch_fallback_inline",
                extra={
                    "structured": {
                        "task_id": task_id,
                        "error_type": type(exc).__name__,
                    }
                },
            )

    # Local/fallback inline execution: persist pre-planned pack in `daily_packs`!
    try:
        from src.pack_planner.planner import plan_daily_pack

        planned_pack, _, _ = plan_daily_pack(
            redacted_child,
            cards,
            date_ist=date_ist,
            use_live_model=bool(cfg.enable_live_ai),
            config=cfg,
        )
        doc_key = f"{child.family_id}:{child.child_id}:d{next_day:03d}"
        repo.put_doc(
            "daily_packs",
            doc_key,
            {
                "family_id": child.family_id,
                "child_id": child.child_id,
                "day_index": next_day,
                "date_ist": date_ist,
                "pack": planned_pack.model_dump(mode="json"),
            },
        )
        return PackPlanningDispatchResult(
            task_id=task_id,
            dispatched_via="local_inline",
            worker_url="in_process",
            status_code=200,
        )
    except Exception as exc:
        logger.warning(
            "local_inline_pack_dispatch_failed",
            extra={"structured": {"error_type": type(exc).__name__}},
        )
        return PackPlanningDispatchResult(
            task_id=task_id,
            dispatched_via="skipped",
            worker_url="",
            status_code=0,
        )


def dispatch_family_book_replan(
    *,
    family_id: str,
    job_id: str,
    date_ist: str,
    traceparent: str | None = None,
    config: AppConfig | None = None,
    storage: StorageBackend | None = None,
) -> list[PackPlanningDispatchResult]:
    """Trigger non-blocking pack refresh for active children in `family_id` after book ingest."""
    cfg = config or get_config()
    repo = storage or get_storage()
    results: list[PackPlanningDispatchResult] = []
    raw_children = repo.list_children(family_id)
    for raw in raw_children[:5]:
        try:
            # Stored child profiles may encrypt display_name; construct safe ChildProfileV1 shell.
            safe_doc = dict(raw)
            safe_doc["display_name"] = "Child"
            safe_doc.pop("encrypted_display_name", None)
            child = ChildProfileV1.model_validate(safe_doc)
            res = dispatch_next_day_pack_job(
                child=child,
                date_ist=date_ist,
                reason=f"book-{job_id[:12]}",
                traceparent=traceparent,
                config=cfg,
                storage=repo,
            )
            results.append(res)
        except Exception:
            continue
    return results
