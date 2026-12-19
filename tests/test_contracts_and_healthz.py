"""Unit tests for Mama Phase 0 contracts and /healthz endpoint."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from src.contracts import (
    DailyPackV1,
    InteractionType,
    LockState,
    ModuleId,
    PackScene,
    ParentAuditEvent,
    TimerLedger,
    Verdict,
    export_json_schemas,
)
from src.main import app


def test_healthz_returns_ok() -> None:
    client = TestClient(app)
    resp = client.get(
        "/healthz",
        headers={"traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "region" in body
    assert "vertex_ai_location" in body


def test_daily_pack_v1_valid_and_cap_bounds() -> None:
    scene = PackScene(
        scene_id="sc-001",
        module=ModuleId.PHONICS_ECHO,
        interaction=InteractionType.VOICE_TURN,
        mama_prompt="Can you say 'ba' like ball?",
        assets=["gs://mama-assets/ball.png"],
        concept_card_ids=["cc-101"],
        max_sec=90,
    )
    pack = DailyPackV1(
        pack_id="pack-2026-12-19",
        date_ist="2026-12-19",
        cap_minutes=15,
        modules_used=[ModuleId.PHONICS_ECHO],
        scenes=[scene],
        parent_agent_verdict=Verdict.APPROVED,
    )
    assert pack.cap_minutes == 15

    with pytest.raises(ValidationError):
        DailyPackV1(
            pack_id="pack-bad-cap",
            date_ist="2026-12-19",
            cap_minutes=31,
            modules_used=[ModuleId.PHONICS_ECHO],
            scenes=[scene],
            parent_agent_verdict=Verdict.APPROVED,
        )


def test_daily_pack_rejects_unlisted_module() -> None:
    scene = PackScene(
        scene_id="sc-002",
        module=ModuleId.NUMBER_GRAB,
        interaction=InteractionType.TAP,
        mama_prompt="Tap three mangoes!",
        max_sec=60,
    )
    with pytest.raises(ValidationError):
        DailyPackV1(
            pack_id="pack-mismatch",
            date_ist="2026-12-19",
            modules_used=[ModuleId.PHONICS_ECHO],
            scenes=[scene],
            parent_agent_verdict=Verdict.APPROVED,
        )


def test_timer_ledger_and_parent_audit_event() -> None:
    ledger = TimerLedger(
        family_id="fam-01",
        date_ist="2026-12-19",
        cap_minutes=15,
        consumed_sec=120,
        last_monotonic_ms=120_000,
        lock_state=LockState.ACTIVE,
        override_count=0,
    )
    assert ledger.consumed_sec == 120

    event = ParentAuditEvent(
        artifact_id="pack-2026-12-19",
        verdict=Verdict.QUARANTINED,
        reasons=["LOW_CONFIDENCE"],
        confidence=0.62,
    )
    assert event.verdict == Verdict.QUARANTINED


def test_export_json_schemas(tmp_path: Path) -> None:
    written = export_json_schemas(tmp_path)
    assert set(written.keys()) == {"DailyPackV1", "TimerLedger", "ParentAuditEvent"}
    for path in written.values():
        assert path.exists()
        assert path.stat().st_size > 0
