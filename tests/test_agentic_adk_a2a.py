"""Tests for the full-agentic `google-adk` + `a2a-sdk` + Cloud Tasks upgrade."""

from __future__ import annotations

import base64
import json
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.agents.curriculum_graph import (
    run_adk_book_ingest,
    run_adk_curriculum_pipeline,
    run_adk_curriculum_pipeline_async,
)
from src.contracts.models import (
    A2AParentGateTaskV1,
    ChildProfileV1,
    DailyPackV1,
    InteractionType,
    LanguageTag,
    LiveUiToolCallV1,
    LiveUiToolName,
    MasteryBriefV1,
    ModuleId,
    MusicCue,
    PackScene,
    SourceTier,
    TapSpec,
    Verdict,
)
from src.parent_agent import (
    QuarantineStore,
    call_parent_gate_a2a,
    mount_a2a_parent_gate_routes,
    router as parent_gate_router,
    set_oidc_verifier,
)
from src.quotas.telemetry import emit_telemetry
from src.storage.repository import InMemoryStorageBackend, set_storage_for_tests
from src.tasks.dispatcher import (
    dispatch_next_day_pack_job,
    set_task_transport_for_tests,
)


def _make_child(
    *,
    child_id: str = "child_adk_01",
    display_name: str = "RiyaPrivateRealName",
    age_years: int = 5,
) -> ChildProfileV1:
    return ChildProfileV1(
        child_id=child_id,
        family_id="fam_adk_01",
        display_name=display_name,
        age_years=age_years,  # type: ignore[arg-type]
        preferred_languages=[LanguageTag.HINGLISH, LanguageTag.EN_IN],
        cap_minutes=15,
        curriculum_day_index=7,
        enabled_modules=[
            ModuleId.PHONICS_ECHO,
            ModuleId.NUMBER_GRAB,
            ModuleId.SORT_CLASSIFY,
            ModuleId.PATTERN_MAT,
        ],
    )


def _make_pack(*, pack_id: str, prompt: str, max_sec: int = 60) -> DailyPackV1:
    scene = PackScene(
        scene_id="sc_a2a_1",
        module=ModuleId.NUMBER_GRAB,
        interaction=InteractionType.TAP,
        mama_prompt=prompt,
        mama_prompt_template="Namaste {{CHILD_NAME}}! " + prompt,
        localized_prompts={"hinglish": prompt},
        max_sec=max_sec,
        wrap_safe=True,
        interaction_spec=TapSpec(
            target_ids=["mango_1", "leaf_1"],
            correct_target_ids=["mango_1"],
        ),
        music_cue=MusicCue(track_asset_id="track_soft_tabla_v1", loudness_lufs=-16.0),
    )
    return DailyPackV1(
        pack_id=pack_id,
        date_ist="2026-12-19",
        day_index=7,
        age_years=5,
        source_tier=SourceTier.PERSONALIZED,
        cap_minutes=15,
        modules_used=[ModuleId.NUMBER_GRAB],
        scenes=[scene],
        parent_agent_verdict=Verdict.APPROVED,
    )


def test_adk_sequential_and_loop_agents_execute_tools_and_adapt_to_struggles() -> None:
    repo = InMemoryStorageBackend()
    set_storage_for_tests(repo)
    child = _make_child()

    # Emit PII-free struggle telemetry on SORT_CLASSIFY so MasteryAnalystAgent prioritizes it!
    emit_telemetry(
        "scene_retry",
        family_id=child.family_id,
        child_id=child.child_id,
        metadata={"module": ModuleId.SORT_CLASSIFY.value, "retry_count": 3},
        storage=repo,
    )
    emit_telemetry(
        "scene_completed",
        family_id=child.family_id,
        child_id=child.child_id,
        metadata={"module": ModuleId.PHONICS_ECHO.value},
        storage=repo,
    )
    emit_telemetry(
        "scene_completed",
        family_id=child.family_id,
        child_id=child.child_id,
        metadata={"module": ModuleId.PHONICS_ECHO.value},
        storage=repo,
    )

    approved_pack, gate_result, trace = run_adk_curriculum_pipeline(
        child=child,
        concept_cards=[],
        date_ist="2026-12-19",
    )

    assert approved_pack is not None
    assert gate_result.pack_verdict.verdict == Verdict.APPROVED
    assert trace["iterations"] == 1
    assert "read_child_telemetry" in trace["tools_called"]
    assert "fetch_family_concept_cards" in trace["tools_called"]
    assert "query_evergreen_templates" in trace["tools_called"]
    assert "select_verified_media_assets" in trace["tools_called"]
    assert "mastery_analyst_agent" in trace["event_authors"]
    assert "pack_planner_agent" in trace["event_authors"]
    assert "parent_gate_bridge_agent" in trace["event_authors"]
    # Struggling module SORT_CLASSIFY must be prioritized first!
    assert approved_pack.modules_used[0] == ModuleId.SORT_CLASSIFY
    # Zero child PII inside generated pack!
    serialized = approved_pack.model_dump_json()
    assert child.display_name not in serialized


def test_adk_loop_agent_self_corrects_after_rejected_attempt() -> None:
    repo = InMemoryStorageBackend()
    set_storage_for_tests(repo)
    child = _make_child()
    seen_feedback: list[list[str]] = []

    def self_correcting_candidate(attempt: int, feedback: list[str]) -> DailyPackV1:
        seen_feedback.append(list(feedback))
        if attempt == 0:
            # First attempt violates dark-pattern rule -> REJECTED by ParentGateBridgeAgent!
            return _make_pack(
                pack_id="cand_bad_0",
                prompt="Win a loot box and keep your daily streak alive!",
            )
        # Second attempt fixes feedback -> APPROVED and escalates out of LoopAgent!
        return _make_pack(
            pack_id="cand_fixed_1",
            prompt="Let's gently tap the bright yellow mango together!",
        )

    approved_pack, gate_result, trace = run_adk_curriculum_pipeline(
        child=child,
        concept_cards=[],
        date_ist="2026-12-19",
        max_retries=2,
        candidate_override=self_correcting_candidate,
    )

    assert approved_pack is not None
    assert approved_pack.pack_id == "cand_fixed_1"
    assert gate_result.pack_verdict.verdict == Verdict.APPROVED
    assert trace["iterations"] == 2
    assert seen_feedback[0] == []
    assert len(seen_feedback[1]) >= 1


@pytest.mark.anyio
async def test_a2a_agent_card_discovery_and_jsonrpc_roundtrip(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REQUIRE_INTERNAL_OIDC", "false")
    q_store = QuarantineStore()

    app = FastAPI()
    app.include_router(parent_gate_router)
    mount_a2a_parent_gate_routes(app, base_url="http://testserver")

    # 1. Verify standard A2A discovery endpoints via sync TestClient
    sync_client = TestClient(app)
    for well_known in ("/.well-known/agent-card.json", "/.well-known/agent.json"):
        resp = sync_client.get(well_known)
        assert resp.status_code == 200
        card = resp.json()
        assert card["name"] == "mama_parent_gate_agent"
        assert any(s["id"] == "evaluate_child_pack" for s in card["skills"])

    # 2. Verify full A2A v1.4 JSON-RPC client -> server round-trip over ASGI transport
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        safe_task = A2AParentGateTaskV1(
            task_id="task_rpc_ok",
            family_id="fam_rpc_01",
            child_id="child_rpc_01",
            candidate_pack=_make_pack(
                pack_id="pack_rpc_safe",
                prompt="Let's gently count three mangoes under the warm sun!",
            ),
        )
        ok_res = await call_parent_gate_a2a(
            safe_task,
            parent_agent_url="http://testserver",
            httpx_client=async_client,
        )
        assert ok_res.pack_verdict.verdict == Verdict.APPROVED

        # Borderline spooky prompt -> QUARANTINED over A2A JSON-RPC
        borderline_task = A2AParentGateTaskV1(
            task_id="task_rpc_quarantine",
            family_id="fam_rpc_01",
            child_id="child_rpc_01",
            candidate_pack=_make_pack(
                pack_id="pack_rpc_spooky",
                prompt="Hurry up! A spooky monster might appear!",
            ),
        )
        q_res = await call_parent_gate_a2a(
            borderline_task,
            quarantine_store=q_store,
            parent_agent_url="http://testserver",
            httpx_client=async_client,
        )
        assert q_res.pack_verdict.verdict == Verdict.QUARANTINED
        assert len(q_store.list_for_family("fam_rpc_01")) >= 1

        # End-to-end ADK Curriculum Pipeline talking over HTTP A2A JSON-RPC!
        child = _make_child()
        adk_pack, adk_gate, adk_trace = await run_adk_curriculum_pipeline_async(
            child=child,
            concept_cards=[],
            date_ist="2026-12-19",
            parent_agent_url="http://testserver",
            a2a_httpx_client=async_client,
        )
        assert adk_pack is not None
        assert adk_gate.pack_verdict.verdict == Verdict.APPROVED
        assert adk_trace["iterations"] == 1


def test_a2a_jsonrpc_enforces_internal_oidc_when_enabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REQUIRE_INTERNAL_OIDC", "true")
    set_oidc_verifier(lambda tok: tok == "valid-internal-sa-oidc")

    app = FastAPI()
    mount_a2a_parent_gate_routes(
        app,
        base_url="http://testserver",
        oidc_verifier_getter=lambda: (lambda tok: tok == "valid-internal-sa-oidc"),
    )
    client = TestClient(app)

    unauth = client.post("/a2a", json={"jsonrpc": "2.0", "id": "1", "method": "SendMessage"})
    assert unauth.status_code == 401

    forbidden = client.post(
        "/a2a",
        json={"jsonrpc": "2.0", "id": "1", "method": "SendMessage"},
        headers={"Authorization": "Bearer wrong-token"},
    )
    assert forbidden.status_code == 403
    set_oidc_verifier(None)


def test_adk_book_ingest_agent_calls_miner_tool() -> None:
    out, tools_called = run_adk_book_ingest(
        family_id="fam_ingest_01",
        job_id="job_ingest_01",
        raw_text="Four happy elephants splashed gently near the lotus pond.",
        image_bytes=None,
        deterministic_miner=lambda: {
            "objects": ["elephants", "lotus"],
            "phonics_cues": ["/e/ as in elephants", "/l/ as in lotus"],
            "counting_motifs": ["4 elephants"],
        },
    )
    assert tools_called == ["mine_sanitized_book_concepts"]
    assert "elephants" in out["objects"]
    assert "4 elephants" in out["counting_motifs"]


def test_cloud_tasks_dispatcher_oidc_and_idempotent_409(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    repo = InMemoryStorageBackend()
    set_storage_for_tests(repo)
    child = _make_child(display_name="AaravNeverSendOverQueue")

    captured: list[tuple[str, dict[str, Any]]] = []

    def fake_transport(
        url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, dict[str, Any]]:
        captured.append((url, body))
        if len(captured) == 1:
            return 200, {"name": body["task"]["name"]}
        return 409, {"error": "ALREADY_EXISTS"}

    set_task_transport_for_tests(fake_transport)
    monkeypatch.setenv("CLOUD_TASKS_ENABLED", "true")
    monkeypatch.setenv("WORKER_URL", "https://mama-curriculum-worker.asia-south1.run.app")

    try:
        first = dispatch_next_day_pack_job(
            child=child,
            date_ist="2026-12-19",
            reason="timer_locked",
            traceparent="00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
            storage=repo,
        )
        assert first.dispatched_via == "cloud_tasks"
        assert first.status_code == 200

        # Duplicate dispatch on same day -> 409 handled cleanly as idempotent success!
        second = dispatch_next_day_pack_job(
            child=child,
            date_ist="2026-12-19",
            reason="timer_locked",
            storage=repo,
        )
        assert second.dispatched_via == "cloud_tasks_deduplicated"
        assert second.status_code == 409

        _, sent_task = captured[0]
        raw_decoded = base64.b64decode(sent_task["task"]["httpRequest"]["body"]).decode("utf-8")
        assert "AaravNeverSendOverQueue" not in raw_decoded
        decoded_json = json.loads(raw_decoded)
        assert decoded_json["child"]["curriculum_day_index"] == child.curriculum_day_index + 1
        assert (
            sent_task["task"]["httpRequest"]["oidcToken"]["audience"]
            == "https://mama-curriculum-worker.asia-south1.run.app"
        )
    finally:
        set_task_transport_for_tests(None)


def test_contracts_mastery_brief_and_live_ui_tool_call_validation() -> None:
    brief = MasteryBriefV1(
        child_id="ch_01",
        age_years=4,
        curriculum_day_index=3,
        mastered_modules=[ModuleId.PHONICS_ECHO],
        struggling_modules=[ModuleId.NUMBER_GRAB],
        recommended_modules=[ModuleId.NUMBER_GRAB, ModuleId.PHONICS_ECHO],
        target_phonics_cues=["/m/ as in mango"],
        target_counting_motifs=["3 mangoes"],
        gentle_scaffolding_note="Count slowly using visual finger cues.",
    )
    assert brief.recommended_modules[0] == ModuleId.NUMBER_GRAB

    tool_call = LiveUiToolCallV1(
        call_id="fc_01",
        tool_name=LiveUiToolName.HIGHLIGHT_HINT_TARGET,
        target_id="mango_1",
    )
    assert tool_call.tool_name == LiveUiToolName.HIGHLIGHT_HINT_TARGET


@pytest.mark.parametrize("thinking_level", ["MINIMAL", "LOW", "MEDIUM", "HIGH"])
def test_default_live4_ui_tools_are_non_blocking_and_valid(thinking_level: str) -> None:
    from google.genai import types as genai_types

    from src.live_voice import DEFAULT_LIVE4_UI_TOOLS, build_live4_setup
    from src.contracts.models import VoiceTurnSpec

    child = _make_child()
    scene = PackScene(
        scene_id="sc_voice_tools",
        module=ModuleId.PHONICS_ECHO,
        interaction=InteractionType.VOICE_TURN,
        mama_prompt="Say 'ma' gently!",
        mama_prompt_template="Hi {{CHILD_NAME}}, say 'ma' gently!",
        max_sec=60,
        interaction_spec=VoiceTurnSpec(
            prompt_key="phonics_ma",
            expected_cues=["ma", "mango"],
            language_register=LanguageTag.HINGLISH,
            offline_touch_choices=["mango", "moon"],
        ),
    )
    setup = build_live4_setup(child, scene, thinking_level=thinking_level)
    assert "tools" in setup
    fn_decls = setup["tools"][0]["function_declarations"]
    names = {d["name"] for d in fn_decls}
    assert names == {
        "highlight_hint_target",
        "trigger_mama_expression",
        "replay_slow_phonics",
        "complete_voice_scene",
    }
    assert all(d["behavior"] == "NON_BLOCKING" for d in fn_decls)

    # Verify google-genai LiveConnectConfig accepts DEFAULT_LIVE4_UI_TOOLS cleanly
    live_cfg = genai_types.LiveConnectConfig(tools=DEFAULT_LIVE4_UI_TOOLS)
    assert live_cfg.tools is not None


def test_main_app_exposes_a2a_discovery_and_timer_lock_triggers_closed_loop(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import time

    from src.auth.dependencies import create_test_parent_token
    from src.auth.totp import generate_totp_code
    from src.main import create_app
    from src.quotas.metrics import reset_metrics_for_tests
    from src.quotas.rate_limiter import reset_rate_limiter_for_tests

    monkeypatch.setenv("MAMA_ENV", "test")
    monkeypatch.setenv("MAMA_TEST_JWT_SECRET", "agentic-e2e-jwt-secret-not-real")
    monkeypatch.setenv("REQUIRE_INTERNAL_OIDC", "false")
    monkeypatch.setenv("CLOUD_TASKS_ENABLED", "false")

    repo = InMemoryStorageBackend()
    set_storage_for_tests(repo)
    reset_metrics_for_tests()
    reset_rate_limiter_for_tests()

    app = create_app("all")
    client = TestClient(app)

    # 1. Standard A2A Agent Card discovery mounted on root app
    card_resp = client.get("/.well-known/agent.json")
    assert card_resp.status_code == 200
    assert card_resp.json()["name"] == "mama_parent_gate_agent"

    # 2. Enroll TOTP, consent, create child with 1-min cap, lock timer -> triggers closed-loop ADK pre-plan!
    tok = create_test_parent_token(family_id="fam-loop-01", email="parent@loop.test")
    headers = {"Authorization": f"Bearer {tok}", "X-Family-Id": "fam-loop-01"}

    enroll = client.post("/v1/parent/totp/enroll", headers=headers).json()
    code = generate_totp_code(enroll["setup_key"], timestamp=int(time.time()))
    assert client.post("/v1/parent/totp/verify", headers=headers, json={"code": code}).status_code == 200
    assert (
        client.post(
            "/v1/parent/consent",
            headers=headers,
            json={
                "vpc_method": "google_authenticator_totp",
                "allow_real_name": True,
                "allow_book_uploads": True,
                "allow_live_voice": True,
            },
        ).status_code
        == 200
    )

    c_resp = client.post(
        "/v1/parent/children",
        headers=headers,
        json={
            "display_name": "KabirSecretName",
            "age_years": 5,
            "preferred_languages": ["hinglish"],
            "cap_minutes": 1,
            "enabled_modules": ["phonics_echo", "number_grab"],
        },
    )
    assert c_resp.status_code == 201
    cid = c_resp.json()["child_id"]

    # First heartbeat initializes boot_id at 0ms, second advances 65_000ms (> 60s cap) -> LOCKED!
    hb0 = client.post(
        "/v1/timer/heartbeat",
        headers=headers,
        json={"child_id": cid, "boot_id": "boot-1", "monotonic_ms": 0},
    )
    assert hb0.status_code == 200
    hb1 = client.post(
        "/v1/timer/heartbeat",
        headers=headers,
        json={"child_id": cid, "boot_id": "boot-1", "monotonic_ms": 65_000},
    )
    assert hb1.status_code == 200
    assert hb1.json()["lock_state"] == "LOCKED"

    # Next-day pack (d002) should now be pre-planned in `daily_packs` with zero PII!
    preplanned = repo.get_doc("daily_packs", f"fam-loop-01:{cid}:d002")
    assert preplanned is not None
    assert "KabirSecretName" not in json.dumps(preplanned)


def test_live_rubric_fallback_to_deterministic_when_api_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from src.config import get_config
    from src.parent_agent.evaluator import evaluate_pack_task

    monkeypatch.setenv("ENABLE_LIVE_AI", "true")
    monkeypatch.setenv("GEMINI_API_KEY", "INVALID_TEST_KEY_FOR_FALLBACK")

    safe_task = A2AParentGateTaskV1(
        task_id="t_live_safe",
        family_id="fam_live_01",
        child_id="ch_live_01",
        candidate_pack=_make_pack(
            pack_id="pk_live_safe",
            prompt="Let's gently count three bright yellow mangoes together!",
        ),
    )
    res_safe = evaluate_pack_task(safe_task, config=get_config(), use_live_model=True)
    assert res_safe.pack_verdict.verdict == Verdict.APPROVED

    spooky_task = A2AParentGateTaskV1(
        task_id="t_live_spooky",
        family_id="fam_live_01",
        child_id="ch_live_01",
        candidate_pack=_make_pack(
            pack_id="pk_live_spooky",
            prompt="Hurry up! A spooky monster might appear!",
        ),
    )
    res_spooky = evaluate_pack_task(spooky_task, config=get_config(), use_live_model=True)
    assert res_spooky.pack_verdict.verdict == Verdict.QUARANTINED


