"""Phase 5 tests: Gemini 4 Live setup/session manager, router hooks, and Android Play Families audit."""

from __future__ import annotations

import json
import re
import types
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.config import AppConfig
from src.contracts.models import (
    ChildProfileV1,
    ConsentReceiptV1,
    InteractionType,
    LanguageTag,
    LockState,
    ModuleId,
    PackScene,
    TimerLedger,
    UsageQuotaLedgerV1,
    VoiceTurnSpec,
)
from src.live_voice import (
    CONSTRAINED_WS_URL,
    FEMALE_VOICE_BY_LANGUAGE,
    LIVE_MODEL,
    SUPPORTED_LANGUAGE_INSTRUCTIONS,
    LiveVoiceDependencies,
    LiveVoiceSessionManager,
    build_live4_setup,
    create_live_voice_router,
    filter_leading_zero_pcm,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
ANDROID_DIR = REPO_ROOT / "android"
MANIFEST_PATH = ANDROID_DIR / "app" / "src" / "main" / "AndroidManifest.xml"
APP_GRADLE_PATH = ANDROID_DIR / "app" / "build.gradle.kts"
GOOGLE_SERVICES_REAL = ANDROID_DIR / "google-services.json"
GOOGLE_SERVICES_EXAMPLE = ANDROID_DIR / "google-services.json.example"

FORBIDDEN_KEY_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z\-_]{35}"),
    re.compile(r"ya29\.[0-9A-Za-z\-_]+"),
    re.compile(r"gh[pousr]_[0-9A-Za-z]{20,}"),
    re.compile(r"github_pat_[0-9A-Za-z_]{20,}"),
)


def _make_child(
    child_id: str = "child-aarav",
    display_name: str = "Aarav",
    age_years: int = 5,
    lang: LanguageTag = LanguageTag.EN_IN,
) -> ChildProfileV1:
    return ChildProfileV1(
        child_id=child_id,
        family_id="fam-01",
        display_name=display_name,
        age_years=age_years,  # type: ignore[arg-type]
        preferred_languages=[lang],
        cap_minutes=15,
    )


def _make_voice_scene(scene_id: str = "sc-voice-01") -> PackScene:
    return PackScene(
        scene_id=scene_id,
        module=ModuleId.PHONICS_ECHO,
        interaction=InteractionType.VOICE_TURN,
        mama_prompt="Can you say 'ma' like mango?",
        mama_prompt_template="Hi {{CHILD_NAME}}, can you say 'ma' like mango?",
        max_sec=90,
        interaction_spec=VoiceTurnSpec(
            prompt_key="phonics_ma_v1",
            expected_cues=["ma", "mango"],
            language_register=LanguageTag.HINGLISH,
            offline_touch_choices=["ma", "ba", "pa"],
        ),
    )


def _assert_no_session_resumption_recursive(obj: Any) -> None:
    forbidden = {"session_resumption", "sessionresumption", "sessionresumptionconfig"}
    if isinstance(obj, dict):
        for key, value in obj.items():
            assert key.lower() not in forbidden, f"ZDR violation: found forbidden key {key!r}"
            _assert_no_session_resumption_recursive(value)
    elif isinstance(obj, list):
        for item in obj:
            _assert_no_session_resumption_recursive(item)


# ---------------------------------------------------------------------------
# 1. build_live4_setup & SUPPORTED_LANGUAGE_INSTRUCTIONS
# ---------------------------------------------------------------------------


def test_supported_language_instructions_covers_all_9_tags() -> None:
    expected = {tag.value for tag in LanguageTag}
    assert len(expected) == 9
    assert set(SUPPORTED_LANGUAGE_INSTRUCTIONS.keys()) == expected
    for tag, instruction in SUPPORTED_LANGUAGE_INSTRUCTIONS.items():
        assert len(instruction) >= 60, f"Instruction too short for {tag}"
        assert "scary" in instruction.lower()
        assert "external links" in instruction.lower()


@pytest.mark.parametrize("lang", list(LanguageTag))
def test_build_live4_setup_all_9_languages_and_zdr(lang: LanguageTag) -> None:
    child = _make_child(display_name="Ananya", age_years=4, lang=lang)
    scene = _make_voice_scene()
    setup = build_live4_setup(child, scene, thinking_level="MINIMAL")

    assert setup["model"] == LIVE_MODEL == "gemini-4-live"
    assert setup["response_modalities"] == ["AUDIO"]
    assert (
        setup["speech_config"]["voice_config"]["prebuilt_voice_config"]["voice_name"]
        == FEMALE_VOICE_BY_LANGUAGE[lang.value]
    )
    assert setup["output_audio_transcription"] == {}
    assert setup["thinking_config"]["thinking_level"] == "MINIMAL"

    # History seeding checks (display_name, age, scene prompt)
    assert setup["history_config"]["initial_history_in_client_content"] is True
    history_text = json.dumps(setup["initial_history"])
    assert "Ananya" in history_text
    assert "4" in history_text
    assert "mango" in history_text

    # ZDR check: zero session resumption fields anywhere
    _assert_no_session_resumption_recursive(setup)
    assert "SessionResumptionConfig" not in json.dumps(setup)


@pytest.mark.parametrize("bad_level", ["minimal", "low", "medium", "high", "AUTO", "XHIGH", ""])
def test_build_live4_setup_rejects_lowercase_or_invalid_thinking_level(bad_level: str) -> None:
    with pytest.raises(ValueError, match="UPPERCASE"):
        build_live4_setup(_make_child(), _make_voice_scene(), thinking_level=bad_level)


@pytest.mark.parametrize("level", ["LOW", "MEDIUM", "HIGH"])
def test_build_live4_setup_requires_non_blocking_tools_for_thinking_levels(level: str) -> None:
    child = _make_child()
    scene = _make_voice_scene()

    # Rejects flat BLOCKING declaration
    with pytest.raises(ValueError, match="NON_BLOCKING"):
        build_live4_setup(
            child,
            scene,
            thinking_level=level,
            tools=[{"name": "show_star", "behavior": "BLOCKING"}],
        )

    # Rejects missing behavior inside function_declarations
    with pytest.raises(ValueError, match="NON_BLOCKING"):
        build_live4_setup(
            child,
            scene,
            thinking_level=level,
            tools=[{"function_declarations": [{"name": "show_star"}]}],
        )

    # Accepts NON_BLOCKING flat and nested declarations
    setup_flat = build_live4_setup(
        child,
        scene,
        thinking_level=level,
        tools=[{"name": "show_star", "behavior": "NON_BLOCKING"}],
    )
    assert setup_flat["thinking_config"]["thinking_level"] == level

    setup_nested = build_live4_setup(
        child,
        scene,
        thinking_level=level,
        tools=[{"function_declarations": [{"name": "show_star", "behavior": "NON_BLOCKING"}]}],
    )
    assert "tools" in setup_nested


# ---------------------------------------------------------------------------
# 2. filter_leading_zero_pcm
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (b"", b""),
        (b"\x00\x00", b""),
        (b"\x00\x00\x00\x00", b""),
        (b"\x00\x01\x00\x00", b"\x00\x01\x00\x00"),
        (b"\x00" * 6, b"\x00" * 6),
        (b"\x01\x02", b"\x01\x02"),
    ],
)
def test_filter_leading_zero_pcm(raw: bytes, expected: bytes) -> None:
    assert filter_leading_zero_pcm(raw) == expected


# ---------------------------------------------------------------------------
# 3. LiveVoiceSessionManager
# ---------------------------------------------------------------------------


def test_session_manager_fallbacks() -> None:
    manager = LiveVoiceSessionManager()
    cfg = AppConfig()
    child = _make_child()
    scene = _make_voice_scene()

    cases = [
        dict(consent_allow_live_voice=False, timer_remaining_sec=300, lock_state=LockState.ACTIVE, quota_allows=True, circuit_breaker_open=False, expected="CONSENT_REQUIRED"),
        dict(consent_allow_live_voice=True, timer_remaining_sec=300, lock_state=LockState.LOCKED, quota_allows=True, circuit_breaker_open=False, expected="TIMER_LOCKED"),
        dict(consent_allow_live_voice=True, timer_remaining_sec=0, lock_state=LockState.ACTIVE, quota_allows=True, circuit_breaker_open=False, expected="TIMER_EXHAUSTED"),
        dict(consent_allow_live_voice=True, timer_remaining_sec=300, lock_state=LockState.ACTIVE, quota_allows=False, circuit_breaker_open=False, expected="QUOTA_EXCEEDED"),
        dict(consent_allow_live_voice=True, timer_remaining_sec=300, lock_state=LockState.ACTIVE, quota_allows=True, circuit_breaker_open=True, expected="CIRCUIT_BREAKER_OPEN"),
    ]
    for case in cases:
        expected_reason = case.pop("expected")
        resp = manager.mint_live_session(child, scene, config=cfg, use_live_api=False, **case)
        assert resp["mode"] == "OFFLINE_TTS_FALLBACK"
        assert resp["reason"] == expected_reason
        assert resp["fallback_prompt_key"] == "phonics_ma_v1"
        assert manager.active_session_count(child.child_id) == 0


def test_session_manager_concurrency_ttl_and_revoke(monkeypatch: pytest.MonkeyPatch) -> None:
    dummy_api_key = "DUMMY_TEST_KEY_SHOULD_NEVER_BE_RETURNED"
    monkeypatch.setenv("GEMINI_API_KEY", dummy_api_key)

    manager = LiveVoiceSessionManager()
    cfg = AppConfig()
    child_a = _make_child(child_id="child-a", display_name="Aarav")
    child_b = _make_child(child_id="child-b", display_name="Diya")
    scene = _make_voice_scene()

    # timer_remaining_sec > 300 gets capped to 300
    s1 = manager.mint_live_session(
        child_a,
        scene,
        consent_allow_live_voice=True,
        timer_remaining_sec=900,
        lock_state=LockState.ACTIVE,
        quota_allows=True,
        circuit_breaker_open=False,
        config=cfg,
        use_live_api=False,
    )
    assert s1["mode"] == "LIVE_4_CONSTRAINED"
    assert s1["ws_url"] == CONSTRAINED_WS_URL
    assert s1["model"] == LIVE_MODEL
    assert s1["expire_in_sec"] == 300
    assert dummy_api_key not in json.dumps(s1)
    assert manager.active_session_count(child_a.child_id) == 1

    # Second concurrent live session for same child falls back cleanly
    s1_dup = manager.mint_live_session(
        child_a,
        scene,
        consent_allow_live_voice=True,
        timer_remaining_sec=120,
        lock_state=LockState.ACTIVE,
        quota_allows=True,
        circuit_breaker_open=False,
        config=cfg,
        use_live_api=False,
    )
    assert s1_dup["mode"] == "OFFLINE_TTS_FALLBACK"
    assert s1_dup["reason"] == "CONCURRENT_SESSION_LIMIT"

    # Sibling can mint independently with ttl <= remaining
    s2 = manager.mint_live_session(
        child_b,
        scene,
        consent_allow_live_voice=True,
        timer_remaining_sec=120,
        lock_state=LockState.SOFT_WRAP,
        quota_allows=True,
        circuit_breaker_open=False,
        config=cfg,
        use_live_api=False,
    )
    assert s2["mode"] == "LIVE_4_CONSTRAINED"
    assert s2["expire_in_sec"] == 120

    # Wrong child cannot revoke child_a's session
    assert manager.revoke_session(child_b.child_id, s1["session_id"]) is False
    # Valid revoke frees the slot
    assert manager.revoke_session(child_a.child_id, s1["session_id"]) is True
    assert manager.revoke_session(child_a.child_id, s1["session_id"]) is False
    assert manager.active_session_count(child_a.child_id) == 0


def test_session_manager_live_api_ephemeral_token_path(monkeypatch: pytest.MonkeyPatch) -> None:
    dummy_key = "DUMMY_ENV_KEY_NOT_LEAKED"
    monkeypatch.setenv("GEMINI_API_KEY", dummy_key)

    fake_token = types.SimpleNamespace(name="auth_tokens/ephemeral-test-123")
    fake_client = MagicMock()
    fake_client.auth_tokens.create.return_value = fake_token

    with patch("google.genai.Client", return_value=fake_client) as mock_client_cls:
        manager = LiveVoiceSessionManager()
        resp = manager.mint_live_session(
            _make_child(),
            _make_voice_scene(),
            consent_allow_live_voice=True,
            timer_remaining_sec=180,
            lock_state=LockState.ACTIVE,
            quota_allows=True,
            circuit_breaker_open=False,
            config=AppConfig(),
            use_live_api=True,
        )

    mock_client_cls.assert_called_once_with(api_key=dummy_key, http_options={"api_version": "v1beta"})
    fake_client.auth_tokens.create.assert_called_once()
    assert resp["mode"] == "LIVE_4_CONSTRAINED"
    assert resp["ephemeral_token"] == "auth_tokens/ephemeral-test-123"
    assert resp["expire_in_sec"] == 180
    assert dummy_key not in json.dumps(resp)


# ---------------------------------------------------------------------------
# 4. FastAPI Router with injectable hooks
# ---------------------------------------------------------------------------


def test_live_voice_router_endpoints() -> None:
    child = _make_child()
    consent = ConsentReceiptV1(
        consent_id="c-01",
        family_id="fam-01",
        accepted_at=datetime.now(timezone.utc),
        vpc_method="google_totp",
        allow_live_voice=True,
    )
    ledger = TimerLedger(
        family_id="fam-01",
        child_id=child.child_id,
        date_ist="2026-12-19",
        cap_minutes=15,
        consumed_sec=750,  # 150s remaining
        lock_state=LockState.ACTIVE,
    )
    quota = UsageQuotaLedgerV1(family_id="fam-01", period_date_ist="2026-12-19")
    manager = LiveVoiceSessionManager()
    allowed_flag = {"rate_ok": True}

    deps = LiveVoiceDependencies(
        session_manager=manager,
        get_child_profile=lambda fid, cid: child if (fid == "fam-01" and cid == child.child_id) else None,
        get_consent_receipt=lambda fid: consent if fid == "fam-01" else None,
        get_timer_ledger=lambda _fid, _cid: ledger,
        get_quota_ledger=lambda _fid: quota,
        quota_allows=lambda _q: True,
        rate_limiter=lambda _fid, _route: allowed_flag["rate_ok"],
        is_circuit_breaker_open=lambda: False,
    )

    test_app = FastAPI()
    test_app.include_router(create_live_voice_router(lambda: deps))
    client = TestClient(test_app)

    scene_payload = _make_voice_scene().model_dump(mode="json")

    # Happy path
    r = client.post(
        "/v1/voice/live-token",
        json={
            "family_id": "fam-01",
            "child_id": child.child_id,
            "scene": scene_payload,
            "thinking_level": "MINIMAL",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "LIVE_4_CONSTRAINED"
    assert body["expire_in_sec"] == 150
    session_id = body["session_id"]

    # Lowercase thinking_level rejected with 422
    r_bad = client.post(
        "/v1/voice/live-token",
        json={
            "family_id": "fam-01",
            "child_id": child.child_id,
            "scene": scene_payload,
            "thinking_level": "minimal",
        },
    )
    assert r_bad.status_code == 422

    # Missing child -> 404
    r_404 = client.post(
        "/v1/voice/live-token",
        json={
            "family_id": "fam-01",
            "child_id": "unknown-child",
            "scene": scene_payload,
        },
    )
    assert r_404.status_code == 404

    # Rate limit -> 429
    allowed_flag["rate_ok"] = False
    r_429 = client.post(
        "/v1/voice/live-token",
        json={
            "family_id": "fam-01",
            "child_id": child.child_id,
            "scene": scene_payload,
        },
    )
    assert r_429.status_code == 429
    allowed_flag["rate_ok"] = True

    # Delete session
    d1 = client.delete(f"/v1/voice/live-token/{session_id}", params={"child_id": child.child_id})
    assert d1.status_code == 200
    assert d1.json()["revoked"] is True

    d2 = client.delete(f"/v1/voice/live-token/{session_id}", params={"child_id": child.child_id})
    assert d2.status_code == 404


# ---------------------------------------------------------------------------
# 5. Android Play Families Manifest, Gradle & Secret Hygiene Audit
# ---------------------------------------------------------------------------


def test_android_manifest_play_families_compliance() -> None:
    assert MANIFEST_PATH.exists(), "Missing android/app/src/main/AndroidManifest.xml"
    android_ns = "{http://schemas.android.com/apk/res/android}"
    tools_ns = "{http://schemas.android.com/tools}"

    tree = ET.parse(MANIFEST_PATH)
    root = tree.getroot()

    permissions = root.findall("uses-permission")
    ad_id_entries = [
        p for p in permissions if p.attrib.get(f"{android_ns}name") == "com.google.android.gms.permission.AD_ID"
    ]
    assert len(ad_id_entries) == 1, "Manifest must explicitly declare AD_ID removal"
    assert ad_id_entries[0].attrib.get(f"{tools_ns}node") == "remove"

    perm_names = {p.attrib.get(f"{android_ns}name", "") for p in permissions}
    assert "android.permission.ACCESS_FINE_LOCATION" not in perm_names
    assert "android.permission.ACCESS_COARSE_LOCATION" not in perm_names
    assert "android.permission.READ_PHONE_STATE" not in perm_names
    assert not any("ads" in p.lower() or "analytics" in p.lower() for p in perm_names)
    assert "android.permission.RECORD_AUDIO" in perm_names

    app_el = root.find("application")
    assert app_el is not None
    assert app_el.attrib.get(f"{android_ns}allowBackup") == "false"
    assert app_el.attrib.get(f"{android_ns}usesCleartextTraffic") == "false"
    assert app_el.findall("receiver") == []
    assert app_el.findall("service") == []


def test_android_gradle_and_secret_hygiene() -> None:
    assert APP_GRADLE_PATH.exists(), "Missing android/app/build.gradle.kts"
    gradle_text = APP_GRADLE_PATH.read_text(encoding="utf-8").lower()

    banned_tokens = (
        "play-services-ads",
        "admob",
        "firebase-analytics",
        "measurement",
        "appsflyer",
        "adjust",
        "mixpanel",
        "amplitude",
        "facebook-android-sdk",
        "branch.io",
    )
    for token in banned_tokens:
        assert token not in gradle_text, f"Banned ad/analytics SDK reference found: {token}"

    assert not GOOGLE_SERVICES_REAL.exists(), "Real google-services.json must NOT be committed"
    assert GOOGLE_SERVICES_EXAMPLE.exists(), "Missing android/google-services.json.example"
    example_text = GOOGLE_SERVICES_EXAMPLE.read_text(encoding="utf-8")
    assert "REPLACE_WITH_" in example_text

    # Scan all files in android/ for accidental hardcoded credentials
    for path in ANDROID_DIR.rglob("*"):
        if not path.is_file():
            continue
        content = path.read_text(encoding="utf-8", errors="ignore")
        for pattern in FORBIDDEN_KEY_PATTERNS:
            assert pattern.search(content) is None, f"Secret-like pattern matched in {path}"
