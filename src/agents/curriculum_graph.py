"""Real `google-adk` Multi-Agent Curriculum & Book Ingestion Graph.

Pipeline topology (`SequentialAgent` + `LoopAgent` + `LlmAgent` + A2A Bridge):
1. `mastery_analyst_agent` (`LlmAgent` + `read_child_telemetry` + `fetch_family_concept_cards`)
   -> writes `MasteryBriefV1` into `session.state["pedagogy_brief"]`.
2. `pack_synthesis_loop` (`LoopAgent`, `max_iterations = max_retries + 1`):
   a. `pack_planner_agent` (`LlmAgent` + `query_evergreen_templates` + `select_verified_media_assets`,
      `output_schema=DailyPackV1`, `output_key="candidate_pack"`)
   b. `parent_gate_bridge_agent` (`BaseAgent` invoking `mama-parent-agent` via `a2a-sdk`,
      setting `EventActions(escalate=True)` on `APPROVED`/`QUARANTINED` or
      `escalate=False` + `session.state["gate_feedback"]` on `REJECTED`).
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import logging
import uuid
import warnings
from typing import Any, AsyncGenerator, Callable, Coroutine, TypeVar

import httpx
from google.adk.agents import BaseAgent, InvocationContext, LlmAgent, SequentialAgent
from google.adk.artifacts.in_memory_artifact_service import InMemoryArtifactService
from google.adk.events.event import Event
from google.adk.events.event_actions import EventActions
from google.adk.memory.in_memory_memory_service import InMemoryMemoryService
from google.adk.runners import Runner
from google.adk.sessions.in_memory_session_service import InMemorySessionService
from google.genai import types
from pydantic import PrivateAttr

from src.agents.runtime import (
    HELIUM_MODEL_NAME,
    MamaAgenticLlm,
    synthesize_pack_from_agent_context,
)
from src.agents.tools import build_book_ingest_tools, build_curriculum_tools
from src.config import AppConfig, get_config
from src.contracts.models import (
    A2AParentGateResultV1,
    A2AParentGateTaskV1,
    AssetRef,
    ChildProfileV1,
    ConceptCardV1,
    DailyPackV1,
    IngestionStatus,
    MasteryBriefV1,
    Verdict,
)
from src.parent_agent.a2a_server import call_parent_gate_a2a
from src.parent_agent.store import QuarantineStore, get_quarantine_store

with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    from google.adk.agents import LoopAgent

logger = logging.getLogger("mama.agents.curriculum_graph")

_T = TypeVar("_T")


def _run_coro_sync(coro: Coroutine[Any, Any, _T]) -> _T:
    """Execute an async ADK runner coroutine safely from both sync and async callers."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(asyncio.run, coro)
        return future.result()


def _collect_media_metadata(pack: DailyPackV1) -> list[AssetRef]:
    assets: list[AssetRef] = []
    seen: set[str] = set()
    for scene in pack.scenes:
        for asset in scene.media_assets:
            if asset.asset_id not in seen:
                seen.add(asset.asset_id)
                assets.append(asset)
    return assets


def _coerce_daily_pack(raw: Any) -> DailyPackV1:
    if isinstance(raw, DailyPackV1):
        return raw
    if isinstance(raw, str):
        return DailyPackV1.model_validate_json(raw)
    if isinstance(raw, dict):
        return DailyPackV1.model_validate(raw)
    raise ValueError(f"Unsupported candidate_pack state type: {type(raw).__name__}")


class ParentGateBridgeAgent(BaseAgent):
    """ADK `BaseAgent` bridging `LoopAgent` to `mama-parent-agent` over `a2a-sdk`."""

    _run_ctx: dict[str, Any] = PrivateAttr()

    def __init__(self, *, name: str, run_ctx: dict[str, Any]) -> None:
        super().__init__(
            name=name,
            description="Submits candidate DailyPackV1 to mama-parent-agent over A2A.",
        )
        self._run_ctx = run_ctx

    async def _run_async_impl(
        self, ctx: InvocationContext
    ) -> AsyncGenerator[Event, None]:
        child: ChildProfileV1 = self._run_ctx["child"]
        active_cards: list[ConceptCardV1] = self._run_ctx["active_cards"]
        blocked_hashes: list[str] = self._run_ctx["blocked_hashes"]
        config: AppConfig = self._run_ctx["config"]
        use_live_model: bool = self._run_ctx["use_live_model"]
        quarantine_store: QuarantineStore = self._run_ctx["quarantine_store"]
        parent_agent_url: str | None = self._run_ctx.get("parent_agent_url")
        httpx_client: httpx.AsyncClient | None = self._run_ctx.get("a2a_httpx_client")

        # Sync pedagogy_brief from ADK session.state if populated by MasteryAnalystAgent.
        brief_state = ctx.session.state.get("pedagogy_brief")
        if brief_state is not None:
            if isinstance(brief_state, BaseModel_or_dict := dict):
                self._run_ctx["pedagogy_brief"] = brief_state
            elif hasattr(brief_state, "model_dump"):
                self._run_ctx["pedagogy_brief"] = brief_state.model_dump(mode="json")
            elif isinstance(brief_state, str) and brief_state.strip().startswith("{"):
                try:
                    self._run_ctx["pedagogy_brief"] = json.loads(brief_state)
                except Exception:
                    pass

        raw_candidate = ctx.session.state.get("candidate_pack")
        candidate = _coerce_daily_pack(raw_candidate)

        # Enforce child.enabled_modules strictly at the planner/bridge boundary.
        allowed_set = set(child.enabled_modules)
        if not set(candidate.modules_used).issubset(allowed_set):
            candidate = synthesize_pack_from_agent_context(
                child=child,
                active_cards=active_cards,
                date_ist=str(self._run_ctx["date_ist"]),
                attempt=int(self._run_ctx.get("attempt", 1)),
                feedback_reasons=list(self._run_ctx.get("gate_feedback", []))
                + ["DISALLOWED_MODULE"],
                pedagogy_brief=self._run_ctx.get("pedagogy_brief"),
            )

        task_id = f"gate_{uuid.uuid4().hex[:12]}"
        gate_task = A2AParentGateTaskV1(
            task_id=task_id,
            family_id=child.family_id,
            child_id=child.child_id,
            candidate_pack=candidate,
            source_ngram_hashes=blocked_hashes,
            media_metadata=_collect_media_metadata(candidate),
        )

        gate_result = await call_parent_gate_a2a(
            gate_task,
            config=config,
            use_live_model=use_live_model,
            quarantine_store=quarantine_store,
            parent_agent_url=parent_agent_url,
            httpx_client=httpx_client,
        )

        verdict = gate_result.pack_verdict.verdict
        reasons = list(gate_result.pack_verdict.reasons)

        self._run_ctx["last_candidate"] = candidate
        self._run_ctx["last_gate_result"] = gate_result
        self._run_ctx["last_task_id"] = task_id
        self._run_ctx["gate_feedback"] = reasons
        self._run_ctx["iterations_executed"] = int(self._run_ctx.get("iterations_executed", 0)) + 1

        should_escalate = verdict in {Verdict.APPROVED, Verdict.QUARANTINED}
        state_delta: dict[str, Any] = {
            "gate_verdict": verdict.value,
            "gate_feedback": reasons,
            "a2a_task_id": task_id,
        }

        summary_text = json.dumps(
            {
                "task_id": task_id,
                "verdict": verdict.value,
                "reasons": reasons,
                "escalate": should_escalate,
            }
        )
        yield Event(
            author=self.name,
            content=types.Content(
                role="model",
                parts=[types.Part.from_text(text=summary_text)],
            ),
            actions=EventActions(
                escalate=should_escalate,
                state_delta=state_delta,
            ),
        )


async def run_adk_curriculum_pipeline_async(
    child: ChildProfileV1,
    concept_cards: list[ConceptCardV1],
    *,
    date_ist: str,
    use_live_model: bool = False,
    max_retries: int = 2,
    config: AppConfig | None = None,
    quarantine_store: QuarantineStore | None = None,
    candidate_override: Callable[[int, list[str]], DailyPackV1] | None = None,
    parent_agent_url: str | None = None,
    a2a_httpx_client: httpx.AsyncClient | None = None,
) -> tuple[DailyPackV1 | None, A2AParentGateResultV1, dict[str, Any]]:
    """Execute the `google-adk` `SequentialAgent` + `LoopAgent` curriculum pipeline."""
    resolved_config = config or get_config()
    resolved_quarantine = quarantine_store or get_quarantine_store()
    active_cards = [c for c in concept_cards if c.status != IngestionStatus.DELETED]

    blocked_hashes: list[str] = []
    seen_hashes: set[str] = set()
    for card in concept_cards:
        for h in card.source_ngram_hashes:
            lh = h.lower()
            if lh not in seen_hashes:
                seen_hashes.add(lh)
                blocked_hashes.append(lh)

    bounded_retries = max(0, min(max_retries, 5))
    tool_trace: list[str] = []

    run_ctx: dict[str, Any] = {
        "family_id": child.family_id,
        "child_id": child.child_id,
        # Scrub real display_name inside ADK context so no LLM prompt ever sees child PII!
        "child": child.model_copy(update={"display_name": "Child"}),
        "active_cards": active_cards,
        "blocked_hashes": blocked_hashes,
        "date_ist": date_ist,
        "attempt": 0,
        "gate_feedback": [],
        "pedagogy_brief": None,
        "config": resolved_config,
        "use_live_model": use_live_model,
        "quarantine_store": resolved_quarantine,
        "candidate_override": candidate_override,
        "parent_agent_url": parent_agent_url,
        "a2a_httpx_client": a2a_httpx_client,
        "iterations_executed": 0,
    }

    analyst_tools, planner_tools = build_curriculum_tools(
        session_cards=active_cards,
        tool_trace_sink=tool_trace,
    )

    analyst_llm = MamaAgenticLlm(
        model=HELIUM_MODEL_NAME,
        persona="mastery_analyst",
        use_live_model=use_live_model,
        config=resolved_config,
        context_getter=lambda: run_ctx,
    )
    planner_llm = MamaAgenticLlm(
        model=HELIUM_MODEL_NAME,
        persona="pack_planner",
        use_live_model=use_live_model,
        config=resolved_config,
        context_getter=lambda: run_ctx,
    )

    mastery_analyst_agent = LlmAgent(
        name="mastery_analyst_agent",
        model=analyst_llm,
        description="Analyzes PII-free child mastery telemetry and family concept motifs.",
        instruction=(
            "Call read_child_telemetry and fetch_family_concept_cards, then output a "
            "MasteryBriefV1 JSON prioritizing calm scaffolding on struggling modules."
        ),
        tools=analyst_tools,
        output_schema=MasteryBriefV1,
        output_key="pedagogy_brief",
    )

    def _sync_planner_from_adk_state(callback_context: Any) -> None:
        state = getattr(callback_context, "state", None)
        if state is None:
            return
        raw_brief = state.get("pedagogy_brief")
        if raw_brief is not None:
            if isinstance(raw_brief, dict):
                run_ctx["pedagogy_brief"] = raw_brief
            elif hasattr(raw_brief, "model_dump"):
                run_ctx["pedagogy_brief"] = raw_brief.model_dump(mode="json")
            elif isinstance(raw_brief, str) and raw_brief.strip().startswith("{"):
                try:
                    run_ctx["pedagogy_brief"] = json.loads(raw_brief)
                except Exception:
                    pass
        raw_feedback = state.get("gate_feedback")
        if isinstance(raw_feedback, list):
            run_ctx["gate_feedback"] = list(raw_feedback)

    pack_planner_instruction = (
        "Call query_evergreen_templates and select_verified_media_assets, incorporate "
        "pedagogy_brief and fix any gate_feedback reasons, then output DailyPackV1 JSON "
        "using {{CHILD_NAME}} placeholder (never real names)."
    )
    pack_planner_agent = LlmAgent(
        name="pack_planner_agent",
        model=planner_llm,
        description="Synthesizes an age-banded, IP-safe candidate DailyPackV1.",
        instruction=lambda _ctx: pack_planner_instruction,
        tools=planner_tools,
        output_schema=DailyPackV1,
        output_key="candidate_pack",
        before_agent_callback=_sync_planner_from_adk_state,
    )

    gate_bridge_agent = ParentGateBridgeAgent(
        name="parent_gate_bridge_agent",
        run_ctx=run_ctx,
    )

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        synthesis_loop = LoopAgent(
            name="pack_synthesis_loop",
            sub_agents=[pack_planner_agent, gate_bridge_agent],
            max_iterations=bounded_retries + 1,
        )
        pipeline = SequentialAgent(
            name="curriculum_director_pipeline",
            sub_agents=[mastery_analyst_agent, synthesis_loop],
        )

    session_service = InMemorySessionService()
    runner = Runner(
        app_name="mama_curriculum_director",
        agent=pipeline,
        session_service=session_service,
        artifact_service=InMemoryArtifactService(),
        memory_service=InMemoryMemoryService(),
    )

    session = await session_service.create_session(
        app_name="mama_curriculum_director",
        user_id=child.family_id,
        state={
            "family_id": child.family_id,
            "child_id": child.child_id,
            "date_ist": date_ist,
            "gate_feedback": [],
        },
    )

    user_msg = types.Content(
        role="user",
        parts=[
            types.Part.from_text(
                text=(
                    f"Synthesize and safety-gate DailyPackV1 for child_id={child.child_id}, "
                    f"age={child.age_years}, day={child.curriculum_day_index}, date_ist={date_ist}."
                )
            )
        ],
    )

    event_authors: list[str] = []
    async for event in runner.run_async(
        user_id=child.family_id,
        session_id=session.id,
        new_message=user_msg,
    ):
        if event.author:
            event_authors.append(event.author)

    final_session = await session_service.get_session(
        app_name="mama_curriculum_director",
        user_id=child.family_id,
        session_id=session.id,
    )

    last_candidate: DailyPackV1 = run_ctx["last_candidate"]
    last_gate_result: A2AParentGateResultV1 = run_ctx["last_gate_result"]

    approved_pack: DailyPackV1 | None = None
    if last_gate_result.pack_verdict.verdict == Verdict.APPROVED:
        approved_pack = last_candidate.model_copy(
            update={
                "parent_agent_verdict": Verdict.APPROVED,
                "scene_verdicts": last_gate_result.scene_verdicts,
            },
            deep=True,
        )

    trace_meta = {
        "session_id": session.id,
        "iterations": int(run_ctx["iterations_executed"]),
        "tools_called": tool_trace,
        "event_authors": event_authors,
        "a2a_task_id": run_ctx.get("last_task_id", ""),
        "session_state_keys": sorted((final_session.state if final_session else {}).keys()),
    }
    return approved_pack, last_gate_result, trace_meta


def run_adk_curriculum_pipeline(
    child: ChildProfileV1,
    concept_cards: list[ConceptCardV1],
    *,
    date_ist: str,
    use_live_model: bool = False,
    max_retries: int = 2,
    config: AppConfig | None = None,
    quarantine_store: QuarantineStore | None = None,
    candidate_override: Callable[[int, list[str]], DailyPackV1] | None = None,
    parent_agent_url: str | None = None,
) -> tuple[DailyPackV1 | None, A2AParentGateResultV1, dict[str, Any]]:
    """Synchronous entrypoint for `run_adk_curriculum_pipeline_async`."""
    return _run_coro_sync(
        run_adk_curriculum_pipeline_async(
            child,
            concept_cards,
            date_ist=date_ist,
            use_live_model=use_live_model,
            max_retries=max_retries,
            config=config,
            quarantine_store=quarantine_store,
            candidate_override=candidate_override,
            parent_agent_url=parent_agent_url,
        )
    )


async def run_adk_book_ingest_async(
    *,
    family_id: str,
    job_id: str,
    raw_text: str | None,
    image_bytes: bytes | None,
    deterministic_miner: Callable[[], dict[str, Any]],
    use_live_model: bool = False,
    config: AppConfig | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Execute `BookIngestAgent` via `google-adk` `Runner` + `FunctionTool`."""
    resolved_config = config or get_config()
    tool_trace: list[str] = []
    run_ctx: dict[str, Any] = {
        "family_id": family_id,
        "job_id": job_id,
        "raw_text": raw_text,
        "image_bytes": image_bytes,
    }
    tools = build_book_ingest_tools(
        miner_fn=deterministic_miner,
        tool_trace_sink=tool_trace,
    )
    ingest_llm = MamaAgenticLlm(
        model=HELIUM_MODEL_NAME,
        persona="book_ingest",
        use_live_model=use_live_model,
        config=resolved_config,
        context_getter=lambda: run_ctx,
    )
    ingest_agent = LlmAgent(
        name="book_ingest_agent",
        model=ingest_llm,
        description="Extracts derived, copyright-safe early-childhood concept cards.",
        instruction=(
            "Call mine_sanitized_book_concepts first, then return derived JSON with "
            "objects, phonics_cues, and counting_motifs without quoting source sentences."
        ),
        tools=tools,
        output_key="extracted_concepts",
    )

    session_service = InMemorySessionService()
    runner = Runner(
        app_name="mama_book_ingest",
        agent=ingest_agent,
        session_service=session_service,
        artifact_service=InMemoryArtifactService(),
        memory_service=InMemoryMemoryService(),
    )
    session = await session_service.create_session(
        app_name="mama_book_ingest",
        user_id=family_id,
        state={"job_id": job_id},
    )
    msg = types.Content(
        role="user",
        parts=[types.Part.from_text(text=f"Extract IP-safe ConceptCardV1 motifs for {job_id}.")],
    )
    final_text = "{}"
    async for event in runner.run_async(
        user_id=family_id,
        session_id=session.id,
        new_message=msg,
    ):
        if event.content and event.content.parts:
            for part in event.content.parts:
                if getattr(part, "text", None):
                    final_text = part.text

    parsed = json.loads(final_text)
    return parsed, tool_trace


def run_adk_book_ingest(
    *,
    family_id: str,
    job_id: str,
    raw_text: str | None,
    image_bytes: bytes | None,
    deterministic_miner: Callable[[], dict[str, Any]],
    use_live_model: bool = False,
    config: AppConfig | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Synchronous entrypoint for `run_adk_book_ingest_async`."""
    return _run_coro_sync(
        run_adk_book_ingest_async(
            family_id=family_id,
            job_id=job_id,
            raw_text=raw_text,
            image_bytes=image_bytes,
            deterministic_miner=deterministic_miner,
            use_live_model=use_live_model,
            config=config,
        )
    )
