"""Standard `a2a-sdk` v1.4 Server & Client for `mama-parent-agent`.

Exposes:
- `GET /.well-known/agent-card.json` & `GET /.well-known/agent.json`:
  Standard A2A `AgentCard` advertising the `evaluate_child_pack` safety/IP skill.
- `POST /a2a`:
  Standard A2A JSON-RPC 2.0 endpoint backed by `DefaultRequestHandler` and
  `ParentGateA2AExecutor` (enforcing internal Cloud Run OIDC when configured).
- `call_parent_gate_a2a(...)`:
  A2A v1.4 JSON-RPC client (`ClientFactory` + OIDC token injection) with fast
  in-process `ParentGateA2AExecutor` fallback when no remote URL is configured.
"""

from __future__ import annotations

import json
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Callable

os.environ.setdefault("OTEL_INSTRUMENTATION_A2A_SDK_ENABLED", "false")

import httpx
from a2a.client.card_resolver import parse_agent_card
from a2a.client.client import ClientConfig
from a2a.client.client_factory import ClientFactory
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryPushNotificationConfigStore, InMemoryTaskStore
from a2a.types import (
    AgentCard,
    Artifact,
    Message,
    Part,
    Role,
    SendMessageRequest,
    Task,
    TaskArtifactUpdateEvent,
    TaskState,
    TaskStatus,
    TaskStatusUpdateEvent,
)
from a2a.utils.constants import PROTOCOL_VERSION_CURRENT, TransportProtocol, VERSION_HEADER
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from google.protobuf import timestamp_pb2
from google.protobuf.json_format import MessageToDict, ParseDict
from google.protobuf.struct_pb2 import Struct, Value

from src.config import AppConfig, get_config
from src.contracts.models import A2AParentGateResultV1, A2AParentGateTaskV1, Verdict
from src.parent_agent.evaluator import evaluate_pack_task
from src.parent_agent.store import QuarantineStore, get_quarantine_store

logger = logging.getLogger("mama.parent_agent.a2a")


def _proto_now() -> timestamp_pb2.Timestamp:
    ts = timestamp_pb2.Timestamp()
    ts.FromDatetime(datetime.now(timezone.utc))
    return ts


def _dict_to_part(data: dict[str, Any]) -> Part:
    part = Part()
    val = Value()
    struct = Struct()
    ParseDict(data, struct)
    val.struct_value.CopyFrom(struct)
    part.data.CopyFrom(val)
    return part


def _text_to_part(text: str) -> Part:
    part = Part()
    part.text = text
    return part


def _coerce_float_ints(obj: Any) -> Any:
    """Recursively convert whole-number floats (`5.0`) back to `int` (`5`) after proto Struct round-trip."""
    if isinstance(obj, float) and obj.is_integer():
        return int(obj)
    if isinstance(obj, dict):
        # Preserve `loudness_lufs` and `confidence` floats cleanly; int fields also accept whole ints!
        return {k: _coerce_float_ints(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_coerce_float_ints(v) for v in obj]
    return obj


def _extract_gate_task_from_message(message: Message | None) -> A2AParentGateTaskV1:
    """Extract and strictly validate `A2AParentGateTaskV1` from an A2A `Message`."""
    if message is None or not message.parts:
        raise ValueError("A2A message contains no parts")

    # Prefer exact JSON text part first (lossless int/float types), then proto DataPart.
    for part in message.parts:
        if part.WhichOneof("content") == "text" and part.text.strip():
            raw_text = part.text.strip()
            if raw_text.startswith("{"):
                return A2AParentGateTaskV1.model_validate_json(raw_text)

    for part in message.parts:
        if part.WhichOneof("content") == "data":
            raw_dict = _coerce_float_ints(MessageToDict(part.data))
            return A2AParentGateTaskV1.model_validate(raw_dict)

    raise ValueError("No valid A2AParentGateTaskV1 payload found in A2A message parts")


def persist_quarantined_gate_result(
    *,
    task: A2AParentGateTaskV1,
    result: A2AParentGateResultV1,
    store: QuarantineStore | None = None,
) -> None:
    """Persist pack- and scene-level QUARANTINED items for 1-tap parent review."""
    resolved_store = store or get_quarantine_store()
    if result.pack_verdict.verdict == Verdict.QUARANTINED:
        resolved_store.put_item(
            task.family_id,
            result.pack_verdict.artifact_id,
            task_id=task.task_id,
            pack_id=task.candidate_pack.pack_id,
            verdict=Verdict.QUARANTINED,
            reasons=result.pack_verdict.reasons,
            confidence=result.pack_verdict.confidence,
            content_snapshot={
                "pack_id": task.candidate_pack.pack_id,
                "date_ist": task.candidate_pack.date_ist,
                "scene_count": len(task.candidate_pack.scenes),
            },
        )

    for scene_verdict, scene in zip(
        result.scene_verdicts, task.candidate_pack.scenes, strict=False
    ):
        if scene_verdict.verdict == Verdict.QUARANTINED:
            resolved_store.put_item(
                task.family_id,
                scene_verdict.artifact_id,
                task_id=task.task_id,
                pack_id=task.candidate_pack.pack_id,
                scene_id=scene.scene_id,
                verdict=Verdict.QUARANTINED,
                reasons=scene_verdict.reasons,
                confidence=scene_verdict.confidence,
                content_snapshot={
                    "scene_id": scene.scene_id,
                    "module": scene.module.value,
                    "mama_prompt": scene.mama_prompt,
                },
            )


def build_parent_agent_card(base_url: str = "http://localhost:8080") -> AgentCard:
    """Construct the standard A2A v1.0 `AgentCard` for `mama-parent-agent`."""
    rpc_endpoint = f"{base_url.rstrip('/')}/a2a"
    card_dict: dict[str, Any] = {
        "name": "mama_parent_gate_agent",
        "description": (
            "Independent Child-Safety, DPDP PII, Loudness (<= -14 LUFS), "
            "Dark-Pattern, and 5-gram IP Parent Gate Critic for Mama Educator (ages 4-6)."
        ),
        "version": "1.1.0",
        "supported_interfaces": [
            {
                "url": rpc_endpoint,
                "protocol_binding": TransportProtocol.JSONRPC,
                "protocol_version": PROTOCOL_VERSION_CURRENT,
            }
        ],
        "default_input_modes": ["application/json", "text/plain"],
        "default_output_modes": ["application/json", "text/plain"],
        "capabilities": {
            "streaming": False,
            "push_notifications": False,
        },
        "skills": [
            {
                "id": "evaluate_child_pack",
                "name": "Evaluate Child DailyPackV1 Safety & IP",
                "description": (
                    "Runs deterministic 5-gram verbatim checks, loudness/autoplay/PII/dark-pattern "
                    "guards, and Gemini critic rubric returning APPROVED, REJECTED, or QUARANTINED."
                ),
                "tags": ["child-safety", "dpdp", "play-families", "parent-gate", "ip-guard"],
                "examples": [
                    "Evaluate candidate DailyPackV1 for age 5 before serving to child mode."
                ],
                "input_modes": ["application/json", "text/plain"],
                "output_modes": ["application/json", "text/plain"],
            }
        ],
        "security_schemes": {
            "cloud_run_oidc": {
                "http_auth_security_scheme": {
                    "scheme": "bearer",
                    "bearer_format": "JWT",
                    "description": "Cloud Run IAM OIDC ID token (`roles/run.invoker`).",
                }
            }
        },
    }
    return parse_agent_card(card_dict)


class ParentGateA2AExecutor(AgentExecutor):
    """`a2a-sdk` `AgentExecutor` evaluating `A2AParentGateTaskV1` payloads."""

    def __init__(
        self,
        *,
        use_live_model: bool | None = None,
        quarantine_store: QuarantineStore | None = None,
    ) -> None:
        self._use_live_override = use_live_model
        self._quarantine_store = quarantine_store

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task_id = context.task_id or f"a2a_task_{uuid.uuid4().hex[:12]}"
        context_id = context.context_id or f"a2a_ctx_{uuid.uuid4().hex[:12]}"

        if not context.current_task:
            submitted_status = TaskStatus(state=TaskState.TASK_STATE_SUBMITTED)
            submitted_status.timestamp.CopyFrom(_proto_now())
            await event_queue.enqueue_event(
                Task(
                    id=task_id,
                    context_id=context_id,
                    status=submitted_status,
                    history=[context.message] if context.message else [],
                )
            )

        try:
            gate_task = _extract_gate_task_from_message(context.message)
            config = get_config()
            use_live = (
                self._use_live_override
                if self._use_live_override is not None
                else config.enable_live_ai
            )
            result = evaluate_pack_task(
                gate_task,
                config=config,
                use_live_model=use_live,
            )
            persist_quarantined_gate_result(
                task=gate_task,
                result=result,
                store=self._quarantine_store,
            )

            result_json = result.model_dump_json()
            result_dict = result.model_dump(mode="json")

            artifact = Artifact(
                artifact_id=result.pack_verdict.artifact_id,
                name="parent_gate_verdict",
                description=f"Verdict={result.pack_verdict.verdict.value}",
                parts=[
                    _text_to_part(result_json),
                    _dict_to_part(result_dict),
                ],
            )
            await event_queue.enqueue_event(
                TaskArtifactUpdateEvent(
                    task_id=task_id,
                    context_id=context_id,
                    artifact=artifact,
                )
            )

            agent_msg = Message(
                message_id=f"msg_{uuid.uuid4().hex[:12]}",
                role=Role.ROLE_AGENT,
                parts=[
                    _text_to_part(result_json),
                    _dict_to_part(result_dict),
                ],
            )
            completed_status = TaskStatus(state=TaskState.TASK_STATE_COMPLETED)
            completed_status.timestamp.CopyFrom(_proto_now())
            completed_status.message.CopyFrom(agent_msg)
            await event_queue.enqueue_event(
                TaskStatusUpdateEvent(
                    task_id=task_id,
                    context_id=context_id,
                    status=completed_status,
                )
            )
        except Exception as exc:
            logger.warning(
                "a2a_parent_gate_execution_failed",
                extra={"structured": {"error_type": type(exc).__name__}},
            )
            err_msg = Message(
                message_id=f"err_{uuid.uuid4().hex[:12]}",
                role=Role.ROLE_AGENT,
                parts=[_text_to_part(json.dumps({"error": str(exc)}))],
            )
            failed_status = TaskStatus(state=TaskState.TASK_STATE_FAILED)
            failed_status.timestamp.CopyFrom(_proto_now())
            failed_status.message.CopyFrom(err_msg)
            await event_queue.enqueue_event(
                TaskStatusUpdateEvent(
                    task_id=task_id,
                    context_id=context_id,
                    status=failed_status,
                )
            )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        task_id = context.task_id or "cancelled"
        context_id = context.context_id or "cancelled"
        canceled_status = TaskStatus(state=TaskState.TASK_STATE_CANCELED)
        canceled_status.timestamp.CopyFrom(_proto_now())
        await event_queue.enqueue_event(
            TaskStatusUpdateEvent(
                task_id=task_id,
                context_id=context_id,
                status=canceled_status,
            )
        )


def mount_a2a_parent_gate_routes(
    app: FastAPI,
    *,
    base_url: str | None = None,
    oidc_verifier_getter: Callable[[], Callable[[str], bool] | None] | None = None,
) -> None:
    """Attach `/.well-known/agent-card.json`, `/.well-known/agent.json`, and `POST /a2a`."""
    resolved_base = (
        base_url
        or os.getenv("PARENT_AGENT_PUBLIC_URL", "").strip()
        or os.getenv("PARENT_AGENT_URL", "").strip()
        or "http://localhost:8080"
    )
    agent_card = build_parent_agent_card(resolved_base)
    executor = ParentGateA2AExecutor()
    task_store = InMemoryTaskStore()
    push_store = InMemoryPushNotificationConfigStore()
    handler = DefaultRequestHandler(
        agent_executor=executor,
        task_store=task_store,
        push_config_store=push_store,
        agent_card=agent_card,
    )

    card_routes_canonical = create_agent_card_routes(
        agent_card,
        card_url="/.well-known/agent-card.json",
    )
    card_routes_alias = create_agent_card_routes(
        agent_card,
        card_url="/.well-known/agent.json",
    )
    rpc_routes = create_jsonrpc_routes(
        handler,
        rpc_url="/a2a",
        enable_v0_3_compat=True,
    )

    # Wrap `/a2a` JSON-RPC Starlette Route(s) with internal Cloud Run OIDC verification!
    from starlette.routing import Route

    guarded_rpc_routes: list[Route] = []
    for route in rpc_routes:
        orig_endpoint = route.endpoint

        async def _guarded_rpc_endpoint(request: Request, _ep: Any = orig_endpoint) -> Any:
            cfg = get_config()
            if cfg.require_internal_oidc:
                auth_hdr = request.headers.get("authorization", "")
                if not auth_hdr.startswith("Bearer ") or not auth_hdr.removeprefix("Bearer ").strip():
                    return JSONResponse(
                        status_code=401,
                        content={"detail": "Missing internal OIDC bearer token"},
                    )
                tok = auth_hdr.removeprefix("Bearer ").strip()
                verifier = oidc_verifier_getter() if oidc_verifier_getter else None
                if verifier is not None and not verifier(tok):
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "Invalid internal OIDC bearer token"},
                    )
            return await _ep(request)

        guarded_rpc_routes.append(
            Route(
                route.path,
                endpoint=_guarded_rpc_endpoint,
                methods=list(route.methods) if route.methods else ["POST"],
                name=route.name,
            )
        )

    # Insert before any SPA catch-all route if present!
    existing_paths = {getattr(r, "path", None) for r in app.routes}
    new_routes = [
        r
        for r in [*card_routes_canonical, *card_routes_alias, *guarded_rpc_routes]
        if getattr(r, "path", None) not in existing_paths
    ]
    insert_idx = len(app.routes)
    for idx, r in enumerate(app.routes):
        if getattr(r, "path", "") in {"/{full_path:path}", "/{spa_path:path}"}:
            insert_idx = idx
            break
    app.routes[insert_idx:insert_idx] = new_routes


def _fetch_cloud_run_id_token(audience: str) -> str | None:
    """Fetch a Cloud Run IAM OIDC ID token for cross-service A2A calls."""
    explicit_test_token = os.getenv("A2A_INTERNAL_BEARER_TOKEN", "").strip()
    if explicit_test_token:
        return explicit_test_token
    try:
        from google.auth.transport.requests import Request as GoogleAuthRequest
        from google.oauth2 import id_token as google_id_token

        return str(google_id_token.fetch_id_token(GoogleAuthRequest(), audience))
    except Exception:
        return None


def _extract_result_from_a2a_stream_items(items: list[Any]) -> A2AParentGateResultV1:
    """Extract `A2AParentGateResultV1` from A2A `StreamResponse` / `Task` / `Message` events."""
    for item in reversed(items):
        # 1.x StreamResponse oneof
        if hasattr(item, "HasField"):
            if item.HasField("artifact_update") and item.artifact_update.HasField("artifact"):
                for part in item.artifact_update.artifact.parts:
                    if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                        return A2AParentGateResultV1.model_validate_json(part.text)
            if item.HasField("task"):
                for art in item.task.artifacts:
                    for part in art.parts:
                        if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                            return A2AParentGateResultV1.model_validate_json(part.text)
                if item.task.status.HasField("message"):
                    for part in item.task.status.message.parts:
                        if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                            return A2AParentGateResultV1.model_validate_json(part.text)
            if item.HasField("status_update") and item.status_update.status.HasField("message"):
                for part in item.status_update.status.message.parts:
                    if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                        return A2AParentGateResultV1.model_validate_json(part.text)
            if item.HasField("message"):
                for part in item.message.parts:
                    if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                        return A2AParentGateResultV1.model_validate_json(part.text)
        # Direct TaskArtifactUpdateEvent / TaskStatusUpdateEvent from in-process EventQueue
        if isinstance(item, TaskArtifactUpdateEvent) and item.HasField("artifact"):
            for part in item.artifact.parts:
                if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                    return A2AParentGateResultV1.model_validate_json(part.text)
        if isinstance(item, TaskStatusUpdateEvent) and item.status.HasField("message"):
            for part in item.status.message.parts:
                if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                    return A2AParentGateResultV1.model_validate_json(part.text)

    raise RuntimeError("A2A Parent Gate stream completed without a valid A2AParentGateResultV1")


async def call_parent_gate_a2a(
    gate_task: A2AParentGateTaskV1,
    *,
    config: AppConfig | None = None,
    use_live_model: bool = False,
    quarantine_store: QuarantineStore | None = None,
    parent_agent_url: str | None = None,
    httpx_client: httpx.AsyncClient | None = None,
) -> A2AParentGateResultV1:
    """Invoke `mama-parent-agent` over standard A2A v1.4 JSON-RPC (or local A2A executor)."""
    cfg = config or get_config()
    resolved_url = (
        parent_agent_url
        or os.getenv("PARENT_AGENT_URL", "").strip()
        or str(getattr(cfg, "parent_agent_url", "") or "").strip()
    )

    msg = Message(
        message_id=f"req_{gate_task.task_id}",
        role=Role.ROLE_USER,
        parts=[
            _text_to_part(gate_task.model_dump_json()),
            _dict_to_part(gate_task.model_dump(mode="json")),
        ],
    )

    if resolved_url or httpx_client is not None:
        base_url = (resolved_url or "http://testserver").rstrip("/")
        headers: dict[str, str] = {VERSION_HEADER: PROTOCOL_VERSION_CURRENT}
        if resolved_url and httpx_client is None:
            oidc_tok = _fetch_cloud_run_id_token(base_url)
            if oidc_tok:
                headers["Authorization"] = f"Bearer {oidc_tok}"

        owns_client = httpx_client is None
        active_client = httpx_client or httpx.AsyncClient(timeout=15.0, headers=headers)
        try:
            card_resp = await active_client.get(
                f"{base_url}/.well-known/agent-card.json",
                headers=headers,
            )
            card_resp.raise_for_status()
            card = parse_agent_card(card_resp.json())
            # Ensure card interface URL matches base_url when behind Cloud Run / ASGI testserver!
            if card.supported_interfaces:
                card.supported_interfaces[0].url = f"{base_url}/a2a"

            client_cfg = ClientConfig(
                httpx_client=active_client,
                supported_protocol_bindings=[TransportProtocol.JSONRPC],
            )
            a2a_client = ClientFactory(client_cfg).create(card)
            smr = SendMessageRequest()
            smr.message.CopyFrom(msg)

            collected: list[Any] = []
            async for event_item in a2a_client.send_message(smr):
                collected.append(event_item)

            result = _extract_result_from_a2a_stream_items(collected)
            # If caller passed an isolated QuarantineStore in tests, ensure quarantine item mirrors locally too.
            if quarantine_store is not None:
                persist_quarantined_gate_result(
                    task=gate_task,
                    result=result,
                    store=quarantine_store,
                )
            return result
        except Exception as exc:
            if httpx_client is not None:
                raise
            logger.warning(
                "remote_a2a_fallback_to_local_executor",
                extra={"structured": {"error_type": type(exc).__name__}},
            )
        finally:
            if owns_client:
                await active_client.aclose()

    # Fast, zero-network in-process execution through `DefaultRequestHandler` + `ParentGateA2AExecutor`!
    from a2a.server.context import ServerCallContext

    executor = ParentGateA2AExecutor(
        use_live_model=use_live_model,
        quarantine_store=quarantine_store,
    )
    local_card = build_parent_agent_card("http://inprocess.local")
    local_handler = DefaultRequestHandler(
        agent_executor=executor,
        task_store=InMemoryTaskStore(),
        push_config_store=InMemoryPushNotificationConfigStore(),
        agent_card=local_card,
    )
    smr = SendMessageRequest()
    smr.message.CopyFrom(msg)
    rpc_result = await local_handler.on_message_send(smr, ServerCallContext())

    # In a2a-sdk 1.x, `on_message_send` returns a `SendMessageResponse` (oneof `task` or `msg`) or `Task`!
    if isinstance(rpc_result, Task):
        for art in rpc_result.artifacts:
            for part in art.parts:
                if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                    return A2AParentGateResultV1.model_validate_json(part.text)
        if rpc_result.status.HasField("message"):
            for part in rpc_result.status.message.parts:
                if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                    return A2AParentGateResultV1.model_validate_json(part.text)
    elif hasattr(rpc_result, "HasField"):
        try:
            if rpc_result.HasField("task"):
                for art in rpc_result.task.artifacts:
                    for part in art.parts:
                        if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                            return A2AParentGateResultV1.model_validate_json(part.text)
                if rpc_result.task.status.HasField("message"):
                    for part in rpc_result.task.status.message.parts:
                        if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                            return A2AParentGateResultV1.model_validate_json(part.text)
        except ValueError:
            pass
        for msg_field in ("message", "msg"):
            try:
                if rpc_result.HasField(msg_field):
                    inner_msg = getattr(rpc_result, msg_field)
                    for part in inner_msg.parts:
                        if part.WhichOneof("content") == "text" and part.text.strip().startswith("{"):
                            return A2AParentGateResultV1.model_validate_json(part.text)
            except ValueError:
                continue

    return _extract_result_from_a2a_stream_items([rpc_result])
