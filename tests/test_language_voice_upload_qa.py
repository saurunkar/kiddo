"""Exhaustive QA suite for 9-language purity, 9 female voices, /v1/public/tts, and GCS BookIngestStore."""

from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import logging
import re
import types
import wave
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from src.book_ingest.extractor import extract_concept_card
from src.book_ingest.sanitizer import strip_image_exif
from src.book_ingest.store import BookIngestStore
from src.config import AppConfig
from src.contracts.models import (
    BookIngestionJobV1,
    ChildProfileV1,
    ConceptCardV1,
    DailyPackV1,
    IngestionStatus,
    InteractionType,
    LanguageTag,
    ModuleId,
    PackScene,
    TapSpec,
    VoiceTurnSpec,
)
from src.live_voice.live4_service import FEMALE_VOICE_BY_LANGUAGE, build_live4_setup
from src.live_voice.tts_service import (
    CLOUD_TTS_FEMALE_VOICES,
    GEMINI_TTS_MODEL,
    build_expressive_mama_ssml,
    clear_tts_cache_for_tests,
    set_cloud_tts_transport_for_tests,
    synthesize_mama_tts,
)
from src.main import create_app
from src.pack_planner.planner import plan_daily_pack
from src.quotas.rate_limiter import reset_rate_limiter_for_tests
from src.storage.gcs_backend import GcsAtomicStorageBackend
from src.storage.repository import InMemoryStorageBackend, set_storage_for_tests
from tests.test_pwa_backend_security import _FakeGcsClient

REPO_ROOT = Path(__file__).resolve().parent.parent
CATALOG_DIR = REPO_ROOT / "catalog" / "evergreen_v1"
ANDROID_CATALOG_DIR = REPO_ROOT / "android" / "app" / "src" / "main" / "assets" / "evergreen_v1"

_LATIN_RE = re.compile(r"[A-Za-z]")
_ASCII_DIGIT_RE = re.compile(r"[0-9]")
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_TELUGU_RE = re.compile(r"[\u0C00-\u0C7F]")
_ANY_INDIC_RE = re.compile(r"[\u0900-\u0DFF]")

# Hindi-only words strictly prohibited inside Marathi (`mr-IN`) prompts
_FORBIDDEN_HINDI_WORDS_IN_MARATHI: frozenset[str] = frozenset(
    {
        "चलो",
        "गिनो",
        "गिनते",
        "चीज़ों",
        "चीजों",
        "पीला",
        "हरा",
        "कौन",
        "शाबाश",
        "आख़िर",
        "आखिर",
        "लगाओ",
        "रखो",
        "बोलो",
        "देखो",
        "कहानी",
        "अगला",
        "अच्छी",
        "आदत",
        "खोजो",
        "पैटर्न",
        "बूंद",
        "हैं",
        "में",
        "और",
        "की",
    }
)

# Hindi Romanized tokens strictly prohibited inside Minglish / Tanglish / Tinglish / en-IN
_FORBIDDEN_ROMAN_HINDI_IN_MINGLISH: frozenset[str] = frozenset(
    {
        "chalo",
        "gino",
        "dekho",
        "pehle",
        "phir",
        "aakhir",
        "shabash",
        "shabaash",
        "lagao",
        "rakho",
        "bolo",
        "achhi",
        "khojo",
    }
)

_FORBIDDEN_ROMAN_HINDI_IN_SOUTH_OR_EN: frozenset[str] = frozenset(
    {
        "namaste",
        "shabash",
        "shabaash",
        "chalo",
        "gino",
        "dekho",
        "lagao",
        "bolo",
    }
)

# Stiff formal plural/textbook imperatives banned across playful preschool scenes
_FORBIDDEN_STIFF_FORMAL_IMPERATIVES: tuple[str, ...] = (
    "नमस्कार",
    "निवडा",
    "स्पर्श करून पहा",
    "योग्य क्रमाने लावा",
    "अचूक निवडा",
    "தேர்ந்தெடுங்கள்",
    "சொல்லுங்கள்",
    "చెప్పండి",
    "ఎంచుకోండి",
)

# Formal greetings that must NEVER be repeated on Scenes 2..6 (`scene_idx >= 1`)
_FORBIDDEN_FOLLOWUP_GREETINGS_LOWER: frozenset[str] = frozenset(
    {
        "नमस्कार",
        "नमस्ते",
        "வணக்கம்",
        "నమస్కారం",
        "namaskar",
        "namaste",
        "vanakkam",
        "namaskaram",
        "hello",
    }
)


def _tokenize_words(text: str) -> list[str]:
    return [tok.strip(".,!?;:'\"()[]{}") for tok in text.split() if tok.strip(".,!?;:'\"()[]{}")]


def _assert_prompt_purity_and_length(
    lang: str,
    raw_prompt: str,
    context: str,
    *,
    scene_idx: int,
) -> None:
    words = raw_prompt.split()
    if scene_idx == 0:
        assert "{{CHILD_NAME}}" in raw_prompt, (
            f"{context} [{lang}] Scene 1 missing {{{{CHILD_NAME}}}}: {raw_prompt!r}"
        )
        assert 5 <= len(words) <= 11, (
            f"{context} [{lang}] Scene 1 must be 5..11 words, got {len(words)}: {raw_prompt!r}"
        )
    else:
        assert "{{CHILD_NAME}}" not in raw_prompt, (
            f"{context} [{lang}] Scene {scene_idx + 1} must NOT repeat {{{{CHILD_NAME}}}}: {raw_prompt!r}"
        )
        assert 3 <= len(words) <= 9, (
            f"{context} [{lang}] Scene {scene_idx + 1} must be 3..9 words, got {len(words)}: {raw_prompt!r}"
        )
        followup_lower_tokens = {w.lower() for w in _tokenize_words(raw_prompt)}
        repeated_greetings = followup_lower_tokens.intersection(_FORBIDDEN_FOLLOWUP_GREETINGS_LOWER)
        assert not repeated_greetings, (
            f"{context} [{lang}] Scene {scene_idx + 1} repeated formal greeting {repeated_greetings}: {raw_prompt!r}"
        )

    for stiff_phrase in _FORBIDDEN_STIFF_FORMAL_IMPERATIVES:
        assert stiff_phrase not in raw_prompt, (
            f"{context} [{lang}] used stiff textbook imperative {stiff_phrase!r}: {raw_prompt!r}"
        )

    stripped = raw_prompt.replace("{{CHILD_NAME}}", "").strip()
    lower_tokens = {w.lower() for w in _tokenize_words(stripped)}

    if lang == LanguageTag.MR_IN.value:
        assert _DEVANAGARI_RE.search(stripped), f"{context} [mr-IN] missing Devanagari: {raw_prompt!r}"
        assert not _LATIN_RE.search(stripped), f"{context} [mr-IN] leaked Latin letters: {raw_prompt!r}"
        assert not _ASCII_DIGIT_RE.search(stripped), f"{context} [mr-IN] leaked ASCII digits: {raw_prompt!r}"
        assert not _TAMIL_RE.search(stripped), f"{context} [mr-IN] leaked Tamil script: {raw_prompt!r}"
        assert not _TELUGU_RE.search(stripped), f"{context} [mr-IN] leaked Telugu script: {raw_prompt!r}"
        mr_tokens = set(_tokenize_words(stripped))
        leaked_hindi = mr_tokens.intersection(_FORBIDDEN_HINDI_WORDS_IN_MARATHI)
        assert not leaked_hindi, f"{context} [mr-IN] leaked Hindi words {leaked_hindi}: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("अरे वा {{CHILD_NAME}}!"), raw_prompt

    elif lang == LanguageTag.HI_IN.value:
        assert _DEVANAGARI_RE.search(stripped), f"{context} [hi-IN] missing Devanagari: {raw_prompt!r}"
        assert not _LATIN_RE.search(stripped), f"{context} [hi-IN] leaked Latin letters: {raw_prompt!r}"
        assert not _TAMIL_RE.search(stripped), f"{context} [hi-IN] leaked Tamil script: {raw_prompt!r}"
        assert not _TELUGU_RE.search(stripped), f"{context} [hi-IN] leaked Telugu script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("अरे वाह {{CHILD_NAME}}!"), raw_prompt

    elif lang == LanguageTag.TA_IN.value:
        assert _TAMIL_RE.search(stripped), f"{context} [ta-IN] missing Tamil script: {raw_prompt!r}"
        assert not _LATIN_RE.search(stripped), f"{context} [ta-IN] leaked Latin letters: {raw_prompt!r}"
        assert not _DEVANAGARI_RE.search(stripped), f"{context} [ta-IN] leaked Devanagari: {raw_prompt!r}"
        assert not _TELUGU_RE.search(stripped), f"{context} [ta-IN] leaked Telugu script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("வா {{CHILD_NAME}} கண்ணா!"), raw_prompt

    elif lang == LanguageTag.TE_IN.value:
        assert _TELUGU_RE.search(stripped), f"{context} [te-IN] missing Telugu script: {raw_prompt!r}"
        assert not _LATIN_RE.search(stripped), f"{context} [te-IN] leaked Latin letters: {raw_prompt!r}"
        assert not _DEVANAGARI_RE.search(stripped), f"{context} [te-IN] leaked Devanagari: {raw_prompt!r}"
        assert not _TAMIL_RE.search(stripped), f"{context} [te-IN] leaked Tamil script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("రా {{CHILD_NAME}} బంగారం!"), raw_prompt

    elif lang == LanguageTag.EN_IN.value:
        assert not _ANY_INDIC_RE.search(stripped), f"{context} [en-IN] leaked Indic script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("Yay {{CHILD_NAME}}! Let's play!"), (
                f"{context} [en-IN] bad greeting: {raw_prompt!r}"
            )
        leaked = lower_tokens.intersection(_FORBIDDEN_ROMAN_HINDI_IN_SOUTH_OR_EN)
        assert not leaked, f"{context} [en-IN] leaked non-English words {leaked}: {raw_prompt!r}"

    elif lang == LanguageTag.MINGLISH.value:
        assert not _ANY_INDIC_RE.search(stripped), f"{context} [minglish] leaked Indic script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("Hey {{CHILD_NAME}}! Chala gammat karuya!"), raw_prompt
        leaked = lower_tokens.intersection(_FORBIDDEN_ROMAN_HINDI_IN_MINGLISH)
        assert not leaked, f"{context} [minglish] leaked Hindi words {leaked}: {raw_prompt!r}"

    elif lang == LanguageTag.HINGLISH.value:
        assert not _ANY_INDIC_RE.search(stripped), f"{context} [hinglish] leaked Indic script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("Hey {{CHILD_NAME}}! Chalo masti mein khelein!"), raw_prompt

    elif lang == LanguageTag.TANGLISH.value:
        assert not _ANY_INDIC_RE.search(stripped), f"{context} [tanglish] leaked Indic script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("Vaa {{CHILD_NAME}} kanna!"), raw_prompt
        leaked = lower_tokens.intersection(_FORBIDDEN_ROMAN_HINDI_IN_SOUTH_OR_EN)
        assert not leaked, f"{context} [tanglish] leaked Hindi words {leaked}: {raw_prompt!r}"

    elif lang == LanguageTag.TINGLISH.value:
        assert not _ANY_INDIC_RE.search(stripped), f"{context} [tinglish] leaked Indic script: {raw_prompt!r}"
        if scene_idx == 0:
            assert raw_prompt.startswith("Raa {{CHILD_NAME}} bangaram!"), raw_prompt
        leaked = lower_tokens.intersection(_FORBIDDEN_ROMAN_HINDI_IN_SOUTH_OR_EN)
        assert not leaked, f"{context} [tinglish] leaked Hindi words {leaked}: {raw_prompt!r}"


# ---------------------------------------------------------------------------
# 1. Exhaustive 540-Pack x 6-Scene x 9-Language (29,160 Prompts) Purity Audit
# ---------------------------------------------------------------------------


def test_all_540_packs_3240_scenes_9_languages_pure_and_synced() -> None:
    packs_gz = CATALOG_DIR / "packs_540.jsonl.gz"
    manifest_json = CATALOG_DIR / "manifest.json"
    android_gz = ANDROID_CATALOG_DIR / "packs_540.jsonl.gz"
    android_manifest = ANDROID_CATALOG_DIR / "manifest.json"

    assert packs_gz.is_file() and manifest_json.is_file()
    assert android_gz.is_file() and android_manifest.is_file()

    # Android offline asset bundle must be byte-for-byte synced with catalog/evergreen_v1
    assert hashlib.sha256(packs_gz.read_bytes()).hexdigest() == hashlib.sha256(
        android_gz.read_bytes()
    ).hexdigest()
    assert hashlib.sha256(manifest_json.read_bytes()).hexdigest() == hashlib.sha256(
        android_manifest.read_bytes()
    ).hexdigest()

    expected_langs = {t.value for t in LanguageTag}
    pack_count = 0
    scene_count = 0
    prompt_count = 0
    number_grab_checked = 0

    with gzip.open(packs_gz, "rt", encoding="utf-8") as fh:
        for raw_line in fh:
            line = raw_line.strip()
            if not line:
                continue
            pack = DailyPackV1.model_validate_json(line)
            pack_count += 1
            for s_idx, scene in enumerate(pack.scenes):
                scene_count += 1
                assert set(scene.localized_prompts.keys()) == expected_langs
                if scene.module == ModuleId.NUMBER_GRAB and isinstance(scene.interaction_spec, TapSpec):
                    number_grab_checked += 1
                    # Must include at least 1 playful distractor card outside correct_target_ids!
                    assert len(scene.interaction_spec.target_ids) > len(
                        scene.interaction_spec.correct_target_ids
                    )
                    assert set(scene.interaction_spec.correct_target_ids).issubset(
                        set(scene.interaction_spec.target_ids)
                    )
                for lang_key, prompt_txt in scene.localized_prompts.items():
                    prompt_count += 1
                    _assert_prompt_purity_and_length(
                        lang_key,
                        prompt_txt,
                        scene.scene_id,
                        scene_idx=s_idx,
                    )

    assert pack_count == 540
    assert scene_count == 3240
    assert prompt_count == 29_160
    assert number_grab_checked > 100


def test_personalized_pack_planner_prompts_also_pure_and_concise() -> None:
    repo = InMemoryStorageBackend()
    set_storage_for_tests(repo)
    try:
        child = ChildProfileV1(
            child_id="ch-qa-mr",
            family_id="fam-qa-1",
            display_name="Swara",
            age_years=4,
            preferred_languages=[LanguageTag.MR_IN, LanguageTag.TA_IN, LanguageTag.TE_IN],
            cap_minutes=15,
        )
        pack, gate, used_fallback = plan_daily_pack(child, [], date_ist="2026-12-20")
        assert used_fallback is False
        assert gate.pack_verdict.verdict.value == "APPROVED"
        for s_idx, scene in enumerate(pack.scenes):
            for lang_key, prompt_txt in scene.localized_prompts.items():
                _assert_prompt_purity_and_length(
                    lang_key,
                    prompt_txt,
                    scene.scene_id,
                    scene_idx=s_idx,
                )
    finally:
        set_storage_for_tests(None)


# ---------------------------------------------------------------------------
# 2. 9 Distinct Cozy Female Voices & /v1/public/tts Endpoint + Tier Chain
# ---------------------------------------------------------------------------


def test_nine_distinct_female_voices_across_live4_and_cloud_tts() -> None:
    expected_tags = {tag.value for tag in LanguageTag}
    assert set(FEMALE_VOICE_BY_LANGUAGE.keys()) == expected_tags
    # All 9 Gemini Live voices MUST be distinct
    assert len(set(FEMALE_VOICE_BY_LANGUAGE.values())) == 9
    assert FEMALE_VOICE_BY_LANGUAGE["mr-IN"] == "Aoede"
    assert FEMALE_VOICE_BY_LANGUAGE["minglish"] == "Leda"
    assert FEMALE_VOICE_BY_LANGUAGE["hi-IN"] == "Kore"
    assert FEMALE_VOICE_BY_LANGUAGE["hinglish"] == "Zephyr"
    assert FEMALE_VOICE_BY_LANGUAGE["ta-IN"] == "Callirrhoe"
    assert FEMALE_VOICE_BY_LANGUAGE["tanglish"] == "Despina"
    assert FEMALE_VOICE_BY_LANGUAGE["te-IN"] == "Vindemiatrix"
    assert FEMALE_VOICE_BY_LANGUAGE["tinglish"] == "Autonoe"
    assert FEMALE_VOICE_BY_LANGUAGE["en-IN"] == "Sulafat"

    # Cloud TTS must also define 9 distinct FEMALE voice profiles
    assert set(CLOUD_TTS_FEMALE_VOICES.keys()) == expected_tags
    distinct_cloud_profiles = {
        (spec.language_code, spec.voice_name, spec.pitch, spec.speaking_rate)
        for spec in CLOUD_TTS_FEMALE_VOICES.values()
    }
    assert len(distinct_cloud_profiles) == 9
    assert all(spec.ssml_gender == "FEMALE" for spec in CLOUD_TTS_FEMALE_VOICES.values())

    scene = PackScene(
        scene_id="sc-voice-qa",
        module=ModuleId.PHONICS_ECHO,
        interaction=InteractionType.VOICE_TURN,
        mama_prompt="Hello {{CHILD_NAME}}! Say 'M' for mango.",
        mama_prompt_template="Hello {{CHILD_NAME}}! Say 'M' for mango.",
        max_sec=60,
        interaction_spec=VoiceTurnSpec(prompt_key="qa_phonics"),
    )
    for lang in LanguageTag:
        child = ChildProfileV1(
            child_id=f"ch-{lang.value}",
            family_id="fam-v",
            display_name="Anvi",
            age_years=4,
            preferred_languages=[lang],
        )
        setup = build_live4_setup(child, scene)
        voice_cfg = setup["speech_config"]["voice_config"]["prebuilt_voice_config"]
        assert voice_cfg["voice_name"] == FEMALE_VOICE_BY_LANGUAGE[lang.value]
        sys_txt = setup["system_instruction"]["parts"][0]["text"]
        assert "You are Mama" in sys_txt
        assert "female" in sys_txt.lower()


def test_public_tts_endpoint_cache_pii_safety_and_live_fallbacks(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setenv("MAMA_ENV", "test")
    clear_tts_cache_for_tests()
    set_cloud_tts_transport_for_tests(None)
    reset_rate_limiter_for_tests()

    app = create_app("all")
    client = TestClient(app)
    caplog.set_level(logging.INFO)

    secret_child_name = "AaravPrivateChildName"

    # 1. Deterministic WAV synthesis across all 9 languages + LRU cache hit + zero PII log leak
    for lang in LanguageTag:
        resp = client.post(
            "/v1/public/tts",
            json={"text": f"नमस्कार {secret_child_name}! ३ आंबे मोजूया.", "language_tag": lang.value},
        )
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("audio/wav")
        assert resp.headers["Cache-Control"] == "public, max-age=86400"
        assert resp.headers["X-Mama-TTS-Cache"] == "MISS"
        with wave.open(io.BytesIO(resp.content), "rb") as wav_fh:
            assert wav_fh.getnchannels() == 1
            assert wav_fh.getframerate() == 24_000
            assert wav_fh.getnframes() > 1000

    repeat = client.post(
        "/v1/public/tts",
        json={"text": f"नमस्कार {secret_child_name}! ३ आंबे मोजूया.", "language_tag": "mr-IN"},
    )
    assert repeat.status_code == 200
    assert repeat.headers["X-Mama-TTS-Cache"] == "HIT"
    assert secret_child_name not in caplog.text

    # Validation bounds (1..220 chars)
    assert client.post("/v1/public/tts", json={"text": "   ", "language_tag": "en-IN"}).status_code == 422
    assert (
        client.post("/v1/public/tts", json={"text": "x" * 225, "language_tag": "en-IN"}).status_code
        == 422
    )

    # 2. Primary Cloud Text-to-Speech v1 REST path (expressive SSML + fallback to plain text)
    ssml_sample = build_expressive_mama_ssml(
        "अरे वा अनन्या! चल खेळूया, ३ आंबे <मोजूया> & हसूया। शाब्बास?"
    )
    ssml_root = ET.fromstring(ssml_sample)
    assert ssml_root.tag == "speak"
    prosody_el = ssml_root.find("prosody")
    assert prosody_el is not None
    assert prosody_el.attrib.get("rate") == "92%"
    assert prosody_el.attrib.get("pitch") == "+1.5st"
    breaks = prosody_el.findall("break")
    assert len(breaks) >= 3
    assert all(b.attrib.get("time") == "220ms" for b in breaks)

    clear_tts_cache_for_tests()
    captured_tts_payloads: list[dict[str, Any]] = []
    fake_mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x10FAKE_MP3_FRAMES"

    def _mock_cloud_tts(
        url: str, payload: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, dict[str, Any]]:
        assert url == "https://texttospeech.googleapis.com/v1/text:synthesize"
        captured_tts_payloads.append(payload)
        return 200, {"audioContent": base64.b64encode(fake_mp3).decode("ascii")}

    set_cloud_tts_transport_for_tests(_mock_cloud_tts)
    try:
        cloud_resp = client.post(
            "/v1/public/tts",
            json={"text": "अरे वा! चल खेळूया, ३ आंबे मोजूया बाळा!", "language_tag": "mr-IN"},
        )
        assert cloud_resp.status_code == 200
        assert cloud_resp.headers["content-type"].startswith("audio/mpeg")
        assert cloud_resp.headers["X-Mama-TTS-Provider"] == "cloud_tts"
        assert cloud_resp.content == fake_mp3
        assert "ssml" in captured_tts_payloads[0]["input"]
        assert '<break time="220ms"/>' in captured_tts_payloads[0]["input"]["ssml"]
        assert captured_tts_payloads[0]["voice"] == {
            "languageCode": "mr-IN",
            "name": "mr-IN-Wavenet-A",
            "ssmlGender": "FEMALE",
        }

        # Verify automatic fallback from SSML to plain text if SSML returns 400
        clear_tts_cache_for_tests()
        fallback_calls: list[dict[str, Any]] = []

        def _ssml_rejecting_cloud_tts(
            _url: str, payload: dict[str, Any], _headers: dict[str, str]
        ) -> tuple[int, dict[str, Any]]:
            fallback_calls.append(payload)
            if "ssml" in payload.get("input", {}):
                return 400, {"error": "SSML unsupported"}
            return 200, {"audioContent": base64.b64encode(fake_mp3).decode("ascii")}

        set_cloud_tts_transport_for_tests(_ssml_rejecting_cloud_tts)
        fb_resp = client.post(
            "/v1/public/tts",
            json={"text": "రా బంగారం! ఆడుకుందాం!", "language_tag": "te-IN"},
        )
        assert fb_resp.status_code == 200
        assert len(fallback_calls) == 2
        assert "ssml" in fallback_calls[0]["input"]
        assert fallback_calls[1]["input"] == {"text": "రా బంగారం! ఆడుకుందాం!"}
    finally:
        set_cloud_tts_transport_for_tests(None)

    # 3. Secondary live fallback: gemini-3.8-flash-lite-tts on v1beta when Cloud TTS fails
    clear_tts_cache_for_tests()
    monkeypatch.setenv("GEMINI_API_KEY", "placeholder_tts_fallback_key_0001")
    fake_wav = repeat.content
    fake_genai_client = MagicMock()
    fake_genai_client.interactions.create.return_value = types.SimpleNamespace(
        output_audio=types.SimpleNamespace(
            data=base64.b64encode(fake_wav).decode("ascii"),
            mime_type="audio/wav",
        )
    )

    def _failing_cloud_tts(
        _url: str, _payload: dict[str, Any], _headers: dict[str, str]
    ) -> tuple[int, dict[str, Any]]:
        return 503, {}

    set_cloud_tts_transport_for_tests(_failing_cloud_tts)
    try:
        with patch("google.genai.Client", return_value=fake_genai_client) as mock_cls:
            res = synthesize_mama_tts(
                "வணக்கம்! 3 மாம்பழங்கள் எண்ணுவோம்.",
                LanguageTag.TA_IN,
                config=AppConfig(),
                force_live=True,
            )
            mock_cls.assert_called_once_with(
                api_key="placeholder_tts_fallback_key_0001",
                http_options={"api_version": "v1beta"},
            )
            call_kwargs = fake_genai_client.interactions.create.call_args.kwargs
            assert call_kwargs["model"] == GEMINI_TTS_MODEL
            assert call_kwargs["store"] is False
            assert (
                call_kwargs["generation_config"]["speech_config"]["voice_config"][
                    "prebuilt_voice_config"
                ]["voice_name"]
                == "Callirrhoe"
            )
            assert res.provider == "gemini_tts"
            assert res.mime_type == "audio/wav"
            assert res.audio_bytes == fake_wav
    finally:
        set_cloud_tts_transport_for_tests(None)
        clear_tts_cache_for_tests()


# ---------------------------------------------------------------------------
# 3. Durable GCS BookIngestStore & Real Multimodal Gemini Extraction
# ---------------------------------------------------------------------------


def test_durable_gcs_book_ingest_store_survives_scale_to_zero_and_enforces_ttl() -> None:
    fake_gcs = _FakeGcsClient()
    bucket_name = "mama-state-gdp-event-hrtrj7"
    gcs_backend_1 = GcsAtomicStorageBackend(bucket_name=bucket_name, client=fake_gcs)
    store_1 = BookIngestStore(backend=gcs_backend_1)

    now = datetime.now(timezone.utc)
    q_path = "uploads-quarantine/fam-books-gcs/job-gcs-01"
    job = BookIngestionJobV1(
        job_id="job-gcs-01",
        family_id="fam-books-gcs",
        mime_type="image/png",
        byte_size=2048,
        page_count=1,
        exif_stripped=True,
        quarantine_object_key=q_path,
        status=IngestionStatus.EXTRACTED,
        concept_card_ids=["card-active-01"],
        created_at=now,
        raw_expires_at=now + timedelta(hours=24),
    )
    active_card = ConceptCardV1(
        card_id="card-active-01",
        family_id="fam-books-gcs",
        job_id="job-gcs-01",
        title_label="Peacock Monsoon Book",
        objects=["peacock", "umbrella", "puddle"],
        phonics_cues=["/p/ as in peacock"],
        counting_motifs=["3 raindrops"],
        source_ngram_hashes=[],
        expires_at=now + timedelta(days=30),
    )
    expired_card = ConceptCardV1(
        card_id="card-expired-01",
        family_id="fam-books-gcs",
        job_id="job-gcs-00",
        title_label="Old Expired Card",
        objects=["kite"],
        phonics_cues=["/k/ as in kite"],
        counting_motifs=["1 kite"],
        source_ngram_hashes=[],
        expires_at=now - timedelta(minutes=5),
    )

    store_1.save_job(job)
    store_1.save_card(active_card)
    store_1.save_card(expired_card)

    bkt = fake_gcs.bucket(bucket_name)
    assert "collections/concept_cards/card-active-01.json" in bkt._objects
    assert "collections/book_jobs/fam-books-gcs:job-gcs-01.json" in bkt._objects

    # Simulate Cloud Run scale-to-zero -> cold-start with brand-new backend & store instances
    gcs_backend_2 = GcsAtomicStorageBackend(bucket_name=bucket_name, client=fake_gcs)
    store_2 = BookIngestStore(backend=gcs_backend_2)

    loaded_job = store_2.get_job("fam-books-gcs", "job-gcs-01")
    assert loaded_job is not None and loaded_job.exif_stripped is True

    visible_cards = store_2.list_cards("fam-books-gcs")
    assert [c.card_id for c in visible_cards] == ["card-active-01"]
    assert store_2.get_card("fam-books-gcs", "card-expired-01") is None

    # Tenant isolation: another family cannot read or delete fam-books-gcs's card
    assert store_2.list_cards("fam-intruder") == []
    assert store_2.delete_card("fam-intruder", "card-active-01") is False

    # 1-tap parent deletion removes card from GCS immediately
    assert store_2.delete_card("fam-books-gcs", "card-active-01") is True
    assert store_2.list_cards("fam-books-gcs") == []
    assert "collections/concept_cards/card-active-01.json" not in bkt._objects


def test_multimodal_live_gemini_book_extraction_with_exif_stripped_image(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "placeholder_helium_multimodal_key_0001")

    # Create JPEG with EXIF metadata and strip EXIF to PNG bytes
    img = Image.new("RGB", (48, 48), color=(250, 210, 70))
    raw_buf = io.BytesIO()
    exif = Image.Exif()
    exif[271] = "CameraMaker"
    img.save(raw_buf, format="JPEG", exif=exif.tobytes())
    clean_png = strip_image_exif(raw_buf.getvalue(), output_format="PNG")

    fake_client = MagicMock()
    fake_client.interactions.create.return_value = types.SimpleNamespace(
        output_text=json.dumps(
            {
                "objects": ["peacock", "mango", "rainbow"],
                "phonics_cues": ["/p/ as in peacock", "/m/ as in mango"],
                "counting_motifs": ["2 peacocks", "4 mangoes"],
            }
        )
    )

    with patch("google.genai.Client", return_value=fake_client) as mock_client_cls:
        card = extract_concept_card(
            family_id="fam-live-book",
            job_id="job-live-01",
            raw_text="Page text about monsoon garden.",
            image_bytes=clean_png,
            title_label="Monsoon Picture Page",
            use_live_model=True,
            config=AppConfig(),
        )

    mock_client_cls.assert_called_once_with(
        api_key="placeholder_helium_multimodal_key_0001",
        http_options={"api_version": "v1beta"},
    )
    call_kwargs = fake_client.interactions.create.call_args.kwargs
    assert call_kwargs["model"] == "gemini-helium"
    assert call_kwargs["store"] is False
    input_blocks = call_kwargs["input"]
    assert any(b.get("type") == "image" and b.get("mime_type") == "image/png" for b in input_blocks)

    assert card.objects == ["peacock", "mango", "rainbow"]
    assert "/p/ as in peacock" in card.phonics_cues
    assert "2 peacocks" in card.counting_motifs
