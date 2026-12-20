"""Regional cozy female Text-to-Speech service for Mama scene prompts.

Synthesis chain:
1. In-memory thread-safe LRU cache (512 entries keyed by sha256(language_tag + ":" + text)).
2. Primary fast synthesis: Google Cloud Text-to-Speech v1 REST (`text:synthesize` via ADC
   bearer token) with 9 distinct `ssmlGender="FEMALE"` voice profiles.
3. Secondary live fallback: `gemini-3.8-flash-lite-tts` (`v1beta`, `store=False`) with the
   9 distinct cozy female Gemini voices when `GEMINI_API_KEY` is configured.
4. Deterministic offline/test fallback: gentle loud-safe (`<= -18 dBFS`) 24 kHz WAV chime.

Zero-PII guarantee: input `text` may contain a child's hydrated `display_name` in memory, so
`text` is NEVER written to logs or persisted to disk.
"""

from __future__ import annotations

import base64
import hashlib
import io
import logging
import math
import os
import re
import struct
import threading
import wave
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any, Callable
from xml.sax.saxutils import escape as xml_escape

import httpx
from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.config import AppConfig, get_config
from src.contracts.models import LanguageTag
from src.live_voice.live4_service import resolve_female_voice_name

logger = logging.getLogger("mama.live_voice.tts")

CLOUD_TTS_ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize"
GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts"
TTS_LRU_MAX_ENTRIES = 512


@dataclass(frozen=True)
class CloudTtsFemaleVoiceSpec:
    """Distinct Google Cloud TTS female voice profile per supported LanguageTag."""

    language_code: str
    voice_name: str
    ssml_gender: str
    pitch: float
    speaking_rate: float
    chime_hz: float


CLOUD_TTS_FEMALE_VOICES: dict[str, CloudTtsFemaleVoiceSpec] = {
    LanguageTag.MR_IN.value: CloudTtsFemaleVoiceSpec(
        language_code="mr-IN",
        voice_name="mr-IN-Wavenet-A",
        ssml_gender="FEMALE",
        pitch=1.0,
        speaking_rate=0.86,
        chime_hz=440.0,
    ),
    LanguageTag.MINGLISH.value: CloudTtsFemaleVoiceSpec(
        language_code="mr-IN",
        voice_name="mr-IN-Wavenet-C",
        ssml_gender="FEMALE",
        pitch=2.2,
        speaking_rate=0.87,
        chime_hz=466.16,
    ),
    LanguageTag.HI_IN.value: CloudTtsFemaleVoiceSpec(
        language_code="hi-IN",
        voice_name="hi-IN-Neural2-A",
        ssml_gender="FEMALE",
        pitch=0.8,
        speaking_rate=0.86,
        chime_hz=493.88,
    ),
    LanguageTag.HINGLISH.value: CloudTtsFemaleVoiceSpec(
        language_code="hi-IN",
        voice_name="hi-IN-Neural2-D",
        ssml_gender="FEMALE",
        pitch=1.8,
        speaking_rate=0.87,
        chime_hz=523.25,
    ),
    LanguageTag.TA_IN.value: CloudTtsFemaleVoiceSpec(
        language_code="ta-IN",
        voice_name="ta-IN-Wavenet-A",
        ssml_gender="FEMALE",
        pitch=1.0,
        speaking_rate=0.86,
        chime_hz=554.37,
    ),
    LanguageTag.TANGLISH.value: CloudTtsFemaleVoiceSpec(
        language_code="ta-IN",
        voice_name="ta-IN-Wavenet-C",
        ssml_gender="FEMALE",
        pitch=2.0,
        speaking_rate=0.87,
        chime_hz=587.33,
    ),
    LanguageTag.TE_IN.value: CloudTtsFemaleVoiceSpec(
        language_code="te-IN",
        voice_name="te-IN-Standard-A",
        ssml_gender="FEMALE",
        pitch=0.6,
        speaking_rate=0.86,
        chime_hz=622.25,
    ),
    LanguageTag.TINGLISH.value: CloudTtsFemaleVoiceSpec(
        language_code="te-IN",
        voice_name="te-IN-Standard-A",
        ssml_gender="FEMALE",
        pitch=2.2,
        speaking_rate=0.90,
        chime_hz=659.25,
    ),
    LanguageTag.EN_IN.value: CloudTtsFemaleVoiceSpec(
        language_code="en-IN",
        voice_name="en-IN-Neural2-A",
        ssml_gender="FEMALE",
        pitch=1.0,
        speaking_rate=0.86,
        chime_hz=698.46,
    ),
}


class PublicTtsRequest(BaseModel):
    """Strict request contract for POST /v1/public/tts."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=220)
    language_tag: LanguageTag = LanguageTag.EN_IN

    @field_validator("text")
    @classmethod
    def _strip_and_require_non_empty(cls, value: str) -> str:
        cleaned = " ".join(value.replace("\x00", "").split()).strip()
        if not cleaned:
            raise ValueError("text must contain non-whitespace characters")
        if len(cleaned) > 220:
            raise ValueError("text must be <= 220 characters")
        return cleaned


@dataclass(frozen=True)
class TtsSynthesisResult:
    audio_bytes: bytes
    mime_type: str
    provider: str
    cache_hit: bool


class _TtsLruCache:
    """Thread-safe bounded LRU cache (512 entries) keyed by SHA-256 digest."""

    def __init__(self, max_entries: int = TTS_LRU_MAX_ENTRIES) -> None:
        self._max_entries = max_entries
        self._lock = threading.Lock()
        self._items: OrderedDict[str, tuple[bytes, str, str]] = OrderedDict()

    @staticmethod
    def make_key(language_tag: str, text: str) -> str:
        return hashlib.sha256(f"{language_tag}:{text}".encode("utf-8")).hexdigest()

    def get(self, key: str) -> tuple[bytes, str, str] | None:
        with self._lock:
            hit = self._items.get(key)
            if hit is None:
                return None
            self._items.move_to_end(key)
            return hit

    def put(self, key: str, audio_bytes: bytes, mime_type: str, provider: str) -> None:
        with self._lock:
            self._items[key] = (audio_bytes, mime_type, provider)
            self._items.move_to_end(key)
            while len(self._items) > self._max_entries:
                self._items.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._items)


_tts_cache = _TtsLruCache(max_entries=TTS_LRU_MAX_ENTRIES)
CloudTtsTransportFn = Callable[[str, dict[str, Any], dict[str, str]], tuple[int, dict[str, Any]]]
_cloud_tts_transport_override: CloudTtsTransportFn | None = None


def clear_tts_cache_for_tests() -> None:
    _tts_cache.clear()


def set_cloud_tts_transport_for_tests(transport: CloudTtsTransportFn | None) -> None:
    global _cloud_tts_transport_override
    _cloud_tts_transport_override = transport


def _fetch_adc_access_token() -> str:
    import google.auth
    from google.auth.transport.requests import Request as GoogleAuthRequest

    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    if not creds.valid:
        creds.refresh(GoogleAuthRequest())
    return str(creds.token or "")


_SSML_PAUSE_PUNCT_RE = re.compile(r"([!?—,।.])(\s+)")


def build_expressive_mama_ssml(text: str) -> str:
    """Build safe, valid SSML with natural 220ms phrase pauses and warm child prosody."""
    escaped = xml_escape(" ".join(text.replace("\x00", "").split()).strip(), {'"': "&quot;", "'": "&apos;"})
    paused = _SSML_PAUSE_PUNCT_RE.sub(r'\1<break time="220ms"/>\2', escaped)
    if '<break time="220ms"/>' not in paused:
        paused = f'{paused}<break time="220ms"/>'
    return f'<speak><prosody rate="92%" pitch="+1.5st">{paused}</prosody></speak>'


def _post_cloud_tts_request(
    input_obj: dict[str, str],
    spec: CloudTtsFemaleVoiceSpec,
    *,
    config: AppConfig,
    token: str | None,
) -> tuple[int, dict[str, Any]]:
    payload: dict[str, Any] = {
        "input": input_obj,
        "voice": {
            "languageCode": spec.language_code,
            "name": spec.voice_name,
            "ssmlGender": spec.ssml_gender,
        },
        "audioConfig": {
            "audioEncoding": "MP3",
            "speakingRate": spec.speaking_rate,
            "pitch": spec.pitch,
        },
    }
    if _cloud_tts_transport_override is not None:
        return _cloud_tts_transport_override(
            CLOUD_TTS_ENDPOINT,
            payload,
            {"Content-Type": "application/json", "x-goog-user-project": config.gcp_project},
        )
    if not token:
        return 401, {}
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "x-goog-user-project": config.gcp_project,
    }
    with httpx.Client(timeout=8.0) as client:
        resp = client.post(CLOUD_TTS_ENDPOINT, json=payload, headers=headers)
        return resp.status_code, (resp.json() if resp.status_code == 200 else {})


def _synthesize_via_cloud_tts(
    text: str,
    spec: CloudTtsFemaleVoiceSpec,
    *,
    config: AppConfig,
) -> tuple[bytes, str] | None:
    token: str | None = None
    if _cloud_tts_transport_override is None:
        token = _fetch_adc_access_token()
        if not token:
            return None

    ssml_text = build_expressive_mama_ssml(text)
    status_code, data = _post_cloud_tts_request(
        {"ssml": ssml_text},
        spec,
        config=config,
        token=token,
    )
    if status_code != 200:
        status_code, data = _post_cloud_tts_request(
            {"text": text},
            spec,
            config=config,
            token=token,
        )
    if status_code != 200:
        return None

    audio_b64 = data.get("audioContent")
    if not isinstance(audio_b64, str) or not audio_b64.strip():
        return None
    raw = base64.b64decode(audio_b64)
    return (raw, "audio/mpeg") if raw else None


def _synthesize_via_gemini_tts(
    text: str,
    language_tag: str,
) -> tuple[bytes, str] | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    from google import genai

    voice_name = resolve_female_voice_name(language_tag)
    client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
    interaction = client.interactions.create(
        model=GEMINI_TTS_MODEL,
        input=[
            {
                "type": "text",
                "text": text,
                "annotations": [
                    {
                        "type": "speech_metadata",
                        "speaker": "Mama",
                        "style": "warm, gentle, cozy Indian female voice for ages 4 to 6",
                    }
                ],
            }
        ],
        generation_config={
            "speech_config": {
                "voice_config": {
                    "prebuilt_voice_config": {
                        "voice_name": voice_name,
                    }
                }
            }
        },
        store=False,
    )
    out_audio = getattr(interaction, "output_audio", None)
    if out_audio is None or not getattr(out_audio, "data", None):
        return None
    raw = (
        base64.b64decode(out_audio.data)
        if isinstance(out_audio.data, str)
        else bytes(out_audio.data)
    )
    mime_type = str(getattr(out_audio, "mime_type", None) or "audio/wav")
    return (raw, mime_type) if raw else None


def synthesize_gentle_chime_wav(language_tag: str) -> bytes:
    """Generate a calm, loud-safe (<= -20 dBFS) 24 kHz mono WAV chime fallback."""
    spec = CLOUD_TTS_FEMALE_VOICES.get(
        language_tag,
        CLOUD_TTS_FEMALE_VOICES[LanguageTag.EN_IN.value],
    )
    sample_rate = 24_000
    duration_sec = 0.32
    num_samples = int(sample_rate * duration_sec)
    f0 = spec.chime_hz
    f1 = f0 * 1.25  # Warm major third overtone

    pcm = bytearray(num_samples * 2)
    for i in range(num_samples):
        t = i / sample_rate
        attack = min(1.0, t / 0.025)
        decay = math.exp(-5.5 * t)
        envelope = attack * decay * 0.08  # Peak ~ -22 dBFS (well below -14 LUFS ceiling)
        sample = envelope * (
            0.75 * math.sin(2.0 * math.pi * f0 * t)
            + 0.25 * math.sin(2.0 * math.pi * f1 * t)
        )
        clamped = max(-32767, min(32767, int(sample * 32767.0)))
        struct.pack_into("<h", pcm, i * 2, clamped)

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_fh:
        wav_fh.setnchannels(1)
        wav_fh.setsampwidth(2)
        wav_fh.setframerate(sample_rate)
        wav_fh.writeframes(bytes(pcm))
    return buf.getvalue()


def synthesize_mama_tts(
    text: str,
    language_tag: LanguageTag | str,
    *,
    config: AppConfig | None = None,
    force_live: bool = False,
) -> TtsSynthesisResult:
    """Synthesize cozy female Mama audio with LRU caching and 3-tier graceful fallback."""
    cfg = config or get_config()
    lang_key = language_tag.value if isinstance(language_tag, LanguageTag) else str(language_tag)
    spec = CLOUD_TTS_FEMALE_VOICES.get(
        lang_key,
        CLOUD_TTS_FEMALE_VOICES[LanguageTag.EN_IN.value],
    )
    cleaned_text = " ".join(text.replace("\x00", "").split()).strip()[:220]
    cache_key = _TtsLruCache.make_key(lang_key, cleaned_text)

    cached = _tts_cache.get(cache_key)
    if cached is not None:
        audio_bytes, mime_type, provider = cached
        return TtsSynthesisResult(
            audio_bytes=audio_bytes,
            mime_type=mime_type,
            provider=provider,
            cache_hit=True,
        )

    is_test_env = cfg.env.strip().lower() == "test"
    if force_live or _cloud_tts_transport_override is not None or not is_test_env:
        try:
            cloud_out = _synthesize_via_cloud_tts(cleaned_text, spec, config=cfg)
            if cloud_out is not None:
                audio_bytes, mime_type = cloud_out
                _tts_cache.put(cache_key, audio_bytes, mime_type, "cloud_tts")
                logger.info(
                    "mama_tts_synthesized",
                    extra={
                        "structured": {
                            "language_tag": lang_key,
                            "char_len": len(cleaned_text),
                            "provider": "cloud_tts",
                            "voice_name": spec.voice_name,
                        }
                    },
                )
                return TtsSynthesisResult(
                    audio_bytes=audio_bytes,
                    mime_type=mime_type,
                    provider="cloud_tts",
                    cache_hit=False,
                )
        except Exception as exc:
            logger.warning(
                "mama_cloud_tts_fallback",
                extra={
                    "structured": {
                        "language_tag": lang_key,
                        "error_type": type(exc).__name__,
                    }
                },
            )

        try:
            gemini_out = _synthesize_via_gemini_tts(cleaned_text, lang_key)
            if gemini_out is not None:
                audio_bytes, mime_type = gemini_out
                _tts_cache.put(cache_key, audio_bytes, mime_type, "gemini_tts")
                logger.info(
                    "mama_tts_synthesized",
                    extra={
                        "structured": {
                            "language_tag": lang_key,
                            "char_len": len(cleaned_text),
                            "provider": "gemini_tts",
                            "voice_name": resolve_female_voice_name(lang_key),
                        }
                    },
                )
                return TtsSynthesisResult(
                    audio_bytes=audio_bytes,
                    mime_type=mime_type,
                    provider="gemini_tts",
                    cache_hit=False,
                )
        except Exception as exc:
            logger.warning(
                "mama_gemini_tts_fallback",
                extra={
                    "structured": {
                        "language_tag": lang_key,
                        "error_type": type(exc).__name__,
                    }
                },
            )

    wav_bytes = synthesize_gentle_chime_wav(lang_key)
    _tts_cache.put(cache_key, wav_bytes, "audio/wav", "deterministic_wav")
    logger.info(
        "mama_tts_synthesized",
        extra={
            "structured": {
                "language_tag": lang_key,
                "char_len": len(cleaned_text),
                "provider": "deterministic_wav",
            }
        },
    )
    return TtsSynthesisResult(
        audio_bytes=wav_bytes,
        mime_type="audio/wav",
        provider="deterministic_wav",
        cache_hit=False,
    )
