"""Gemini 4 Live constrained WebSocket session builder and ephemeral token manager.

Design guarantees:
- Zero Data Retention (ZDR): never emits SessionResumptionConfig / session_resumption.
- PII safety: child display_name is seeded into in-memory history turns only and never logged.
- Secret safety: raw GEMINI_API_KEY is never returned to clients or written to logs.
- Child safety: gentle 1-2 sentence age-4-6 turns, zero scary content, zero external links.
"""

from __future__ import annotations

import logging
import os
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from src.config import AppConfig
from src.contracts.models import (
    ChildProfileV1,
    LanguageTag,
    LockState,
    PackScene,
    VoiceTurnSpec,
)

logger = logging.getLogger("mama.live_voice")

LIVE_MODEL = "gemini-4-live"
CONSTRAINED_WS_URL = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"
)
FEMALE_VOICE_BY_LANGUAGE: dict[str, str] = {
    LanguageTag.MR_IN.value: "Aoede",
    LanguageTag.MINGLISH.value: "Leda",
    LanguageTag.HI_IN.value: "Kore",
    LanguageTag.HINGLISH.value: "Zephyr",
    LanguageTag.TA_IN.value: "Callirrhoe",
    LanguageTag.TANGLISH.value: "Despina",
    LanguageTag.TE_IN.value: "Vindemiatrix",
    LanguageTag.TINGLISH.value: "Autonoe",
    LanguageTag.EN_IN.value: "Sulafat",
}
DEFAULT_FEMALE_VOICE_NAME = FEMALE_VOICE_BY_LANGUAGE[LanguageTag.EN_IN.value]
PRESET_VOICE_NAME = DEFAULT_FEMALE_VOICE_NAME
MAX_EPHEMERAL_TTL_SEC = 300
HANDSHAKE_EXPIRE_SEC = 60
MAX_NEW_SESSION_WINDOW_SEC = HANDSHAKE_EXPIRE_SEC

VALID_THINKING_LEVELS: frozenset[str] = frozenset({"MINIMAL", "LOW", "MEDIUM", "HIGH"})
_NON_BLOCKING_TOOL_LEVELS: frozenset[str] = frozenset({"LOW", "MEDIUM", "HIGH"})

DEFAULT_LIVE4_UI_TOOLS: list[dict[str, Any]] = [
    {
        "function_declarations": [
            {
                "name": "highlight_hint_target",
                "description": (
                    "Gently pulse and highlight an on-screen visual card or object "
                    "to guide the child during the voice turn."
                ),
                "behavior": "NON_BLOCKING",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "target_id": {
                            "type": "STRING",
                            "description": "ID or label of the visual target to highlight.",
                        }
                    },
                    "required": ["target_id"],
                },
            },
            {
                "name": "trigger_mama_expression",
                "description": (
                    "Switch Mama mascot's facial animation on stage while speaking or celebrating."
                ),
                "behavior": "NON_BLOCKING",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "expression": {
                            "type": "STRING",
                            "enum": [
                                "idle",
                                "listening",
                                "speaking",
                                "encouraging",
                                "soft_wrap_wave",
                            ],
                        }
                    },
                    "required": ["expression"],
                },
            },
            {
                "name": "replay_slow_phonics",
                "description": "Display and chime a slow syllable/phonics breakdown on screen.",
                "behavior": "NON_BLOCKING",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "phonics_cue": {
                            "type": "STRING",
                            "description": "Short phonics cue such as '/m/ - ma - mango'.",
                        }
                    },
                    "required": ["phonics_cue"],
                },
            },
            {
                "name": "complete_voice_scene",
                "description": (
                    "Mark the current voice scene gently completed after the child responds warmly."
                ),
                "behavior": "NON_BLOCKING",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "encouragement_badge": {
                            "type": "STRING",
                            "description": "Short celebratory badge label like 'star_smile'.",
                        }
                    },
                },
            },
        ]
    }
]

_BASE_SAFETY_GUIDANCE = (
    "Use warm, playful, encouraging language appropriate for ages 4 to 6. "
    "Keep every turn gentle and short (1 to 2 sentences). "
    "Never produce scary, violent, or shaming content. "
    "Never include external links, URLs, ads, or requests for personal information."
)

SUPPORTED_LANGUAGE_INSTRUCTIONS: dict[str, str] = {
    LanguageTag.EN_IN.value: (
        "Speak in clear, gentle Indian English (en-IN) using everyday words a young child knows. "
        "Mirror the child's warm rhythm naturally; if they mix in a home-language word, acknowledge it gently "
        f"without correcting harshly. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.HI_IN.value: (
        "Speak in soft, simple Hindi (hi-IN) suitable for ages 4 to 6. "
        "Use familiar Devanagari phrasing and mirror the child's natural pacing, gently welcoming any English "
        f"words they mix in. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.MR_IN.value: (
        "Speak in warm, friendly Marathi (mr-IN) with short child-friendly words. "
        "Mirror the child's natural switch if they slip in a Hindi or English word, keeping the tone joyful "
        f"and reassuring. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.TA_IN.value: (
        "Speak in gentle, melodic Tamil (ta-IN) with simple words for young listeners. "
        "Mirror the child's natural code-mix smoothly if they add an English word, praising their effort softly. "
        f"{_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.TE_IN.value: (
        "Speak in warm, cheerful Telugu (te-IN) using simple everyday vocabulary for ages 4 to 6. "
        "Mirror the child's natural switch gently if they sprinkle in an English word, without strict correction. "
        f"{_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.HINGLISH.value: (
        "Speak in natural, cozy Hinglish (warm Hindi-English code-mix common in Indian homes). "
        "Mirror the child's Hinglish switch naturally—matching their balance of Hindi and English phrases—with "
        f"playful rhythm. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.TINGLISH.value: (
        "Speak in friendly, natural Tinglish (Telugu-English code-mix). "
        "Mirror the child's Tinglish switch naturally as they blend Telugu and English words, encouraging them "
        f"with gentle warmth. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.TANGLISH.value: (
        "Speak in playful, natural Tanglish (Tamil-English code-mix). "
        "Mirror the child's Tanglish switch smoothly when they blend Tamil and English words, keeping turns "
        f"short and celebratory. {_BASE_SAFETY_GUIDANCE}"
    ),
    LanguageTag.MINGLISH.value: (
        "Speak in cozy, natural Minglish (Marathi-English code-mix). "
        "Mirror the child's Minglish switch warmly as they combine Marathi and English words, using gentle "
        f"encouragement. {_BASE_SAFETY_GUIDANCE}"
    ),
}


def _validate_thinking_and_tools(
    thinking_level: str,
    tools: list[dict[str, Any]] | None,
) -> None:
    if not isinstance(thinking_level, str) or thinking_level not in VALID_THINKING_LEVELS:
        raise ValueError(
            f"Invalid thinking_level {thinking_level!r}. "
            f"Must be UPPERCASE one of: {sorted(VALID_THINKING_LEVELS)}."
        )
    if thinking_level not in _NON_BLOCKING_TOOL_LEVELS or not tools:
        return

    for idx, tool in enumerate(tools):
        if not isinstance(tool, dict):
            raise ValueError(f"Tool entry at index {idx} must be a dict.")
        fn_decls = tool.get("function_declarations") or tool.get("functionDeclarations")
        if fn_decls is not None:
            if not isinstance(fn_decls, list):
                raise ValueError(f"Tool entry at index {idx} has non-list function_declarations.")
            for d_idx, decl in enumerate(fn_decls):
                if not isinstance(decl, dict) or decl.get("behavior") != "NON_BLOCKING":
                    raise ValueError(
                        f"Tool declaration [{idx}][{d_idx}] must set behavior='NON_BLOCKING' "
                        f"when thinking_level={thinking_level!r}."
                    )
        else:
            if tool.get("behavior") != "NON_BLOCKING":
                raise ValueError(
                    f"Tool declaration at index {idx} must set behavior='NON_BLOCKING' "
                    f"when thinking_level={thinking_level!r}."
                )


def _resolve_scene_prompt(child: ChildProfileV1, scene: PackScene) -> str:
    for lang in child.preferred_languages:
        localized = scene.localized_prompts.get(lang.value)
        if localized:
            return localized.replace("{{CHILD_NAME}}", child.display_name)
    if scene.mama_prompt_template:
        return scene.mama_prompt_template.replace("{{CHILD_NAME}}", child.display_name)
    return scene.mama_prompt.replace("{{CHILD_NAME}}", child.display_name)


def resolve_female_voice_name(language_tag: str | LanguageTag) -> str:
    """Return the cozy female Gemini prebuilt voice assigned to language_tag."""
    key = language_tag.value if isinstance(language_tag, LanguageTag) else str(language_tag)
    return FEMALE_VOICE_BY_LANGUAGE.get(key, DEFAULT_FEMALE_VOICE_NAME)


def _build_system_instruction_text(child: ChildProfileV1, scene: PackScene) -> str:
    preferred_keys = [lang.value for lang in child.preferred_languages]
    primary_key = preferred_keys[0] if preferred_keys else LanguageTag.EN_IN.value
    lang_block = SUPPORTED_LANGUAGE_INSTRUCTIONS.get(
        primary_key, SUPPORTED_LANGUAGE_INSTRUCTIONS[LanguageTag.EN_IN.value]
    )
    extra_langs = ", ".join(preferred_keys[1:])
    extra_line = (
        f" The child may also switch into: {extra_langs}; mirror those switches warmly."
        if extra_langs
        else ""
    )
    return (
        f"You are Mama, a warm, cozy female early-learning companion for a {child.age_years}-year-old child. "
        f"Always speak with a gentle, affectionate maternal female voice. "
        f"Current activity module: {scene.module.value}. "
        f"{lang_block}{extra_line}"
    )


def _fallback_prompt_key(scene: PackScene) -> str:
    if isinstance(scene.interaction_spec, VoiceTurnSpec):
        return scene.interaction_spec.prompt_key
    return f"scene:{scene.scene_id}"


def build_live4_setup(
    child: ChildProfileV1,
    scene: PackScene,
    *,
    thinking_level: str = "MINIMAL",
    tools: list[dict[str, Any]] | None = None,
    include_default_ui_tools: bool = True,
) -> dict[str, Any]:
    """Build a ZDR-compliant Gemini 4 Live setup payload for a child voice turn.

    Explicitly omits SessionResumptionConfig / session_resumption so no session
    state is retained server-side. Injects child-safe `NON_BLOCKING` UI stage
    tools by default unless custom `tools` are supplied or `include_default_ui_tools=False`.
    """
    import copy

    effective_tools = (
        tools
        if tools is not None
        else (copy.deepcopy(DEFAULT_LIVE4_UI_TOOLS) if include_default_ui_tools else None)
    )
    _validate_thinking_and_tools(thinking_level, effective_tools)

    scene_prompt = _resolve_scene_prompt(child, scene)
    system_text = _build_system_instruction_text(child, scene)
    primary_lang = child.preferred_languages[0].value if child.preferred_languages else LanguageTag.EN_IN.value
    voice_name = resolve_female_voice_name(primary_lang)

    setup: dict[str, Any] = {
        "model": LIVE_MODEL,
        "generation_config": {
            "response_modalities": ["AUDIO"],
            "speech_config": {
                "voice_config": {
                    "prebuilt_voice_config": {
                        "voice_name": voice_name,
                    }
                }
            },
            "thinking_config": {
                "thinking_level": thinking_level,
            },
        },
        "response_modalities": ["AUDIO"],
        "speech_config": {
            "voice_config": {
                "prebuilt_voice_config": {
                    "voice_name": voice_name,
                }
            }
        },
        "thinking_config": {
            "thinking_level": thinking_level,
        },
        "system_instruction": {
            "parts": [{"text": system_text}],
        },
        "output_audio_transcription": {},
        "history_config": {
            "initial_history_in_client_content": True,
        },
        "initial_history": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            f"Session context (in-memory only): child name is {child.display_name}, "
                            f"age {child.age_years}, language {primary_lang}, "
                            f"module {scene.module.value}."
                        )
                    }
                ],
            },
            {
                "role": "model",
                "parts": [
                    {
                        "text": scene_prompt,
                    }
                ],
            },
        ],
    }

    if effective_tools is not None:
        setup["tools"] = effective_tools

    # ZDR guarantee: SessionResumptionConfig / session_resumption is deliberately omitted.
    return setup


def filter_leading_zero_pcm(chunk: bytes) -> bytes:
    """Discard empty or <= 4-byte all-zero leading 24 kHz PCM chunks."""
    if not chunk:
        return b""
    if len(chunk) <= 4 and all(byte == 0 for byte in chunk):
        return b""
    return chunk


@dataclass
class _ActiveSession:
    session_id: str
    child_id: str
    scene_id: str
    expires_at_monotonic: float
    expires_at_utc: str
    handshake_expire_sec: int = HANDSHAKE_EXPIRE_SEC
    uses: int = 1


def _mint_ephemeral_token_via_genai(
    *,
    api_key: str,
    model: str,
    setup: dict[str, Any],
    ttl_sec: int,
    handshake_expire_sec: int = HANDSHAKE_EXPIRE_SEC,
) -> str:
    """Mint a single-use ephemeral auth token using google-genai v1beta auth_tokens."""
    from google import genai
    from google.genai import types

    now = datetime.now(timezone.utc)
    effective_handshake_sec = max(1, min(int(ttl_sec), int(handshake_expire_sec)))
    expire_time = (now + timedelta(seconds=ttl_sec)).isoformat().replace("+00:00", "Z")
    new_session_expire_time = (
        now + timedelta(seconds=effective_handshake_sec)
    ).isoformat().replace("+00:00", "Z")

    system_parts = setup.get("system_instruction", {}).get("parts", [])
    system_text = system_parts[0]["text"] if system_parts else ""
    thinking_level_str = setup.get("thinking_config", {}).get("thinking_level", "MINIMAL")
    voice_name = (
        setup.get("speech_config", {})
        .get("voice_config", {})
        .get("prebuilt_voice_config", {})
        .get("voice_name")
        or DEFAULT_FEMALE_VOICE_NAME
    )

    live_config_kwargs: dict[str, Any] = {
        "response_modalities": [types.Modality.AUDIO],
        "speech_config": types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
            )
        ),
        "thinking_config": types.ThinkingConfig(
            thinking_level=types.ThinkingLevel(thinking_level_str)
        ),
        "system_instruction": types.Content(parts=[types.Part(text=system_text)]),
        "output_audio_transcription": types.AudioTranscriptionConfig(),
        "history_config": types.HistoryConfig(initial_history_in_client_content=True),
    }
    if "tools" in setup:
        live_config_kwargs["tools"] = setup["tools"]

    client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
    token = client.auth_tokens.create(
        config=types.CreateAuthTokenConfig(
            uses=1,
            expire_time=expire_time,
            new_session_expire_time=new_session_expire_time,
            live_connect_constraints=types.LiveConnectConstraints(
                model=f"models/{model}",
                config=types.LiveConnectConfig(**live_config_kwargs),
            ),
        )
    )
    if not token.name:
        raise RuntimeError("auth_tokens.create returned empty token name")
    return token.name


class LiveVoiceSessionManager:
    """In-memory coordinator enforcing max 1 concurrent Gemini 4 Live session per child."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._active_by_child: dict[str, _ActiveSession] = {}
        self._sessions: dict[str, _ActiveSession] = {}

    def _prune_expired_locked(self, now_monotonic: float) -> None:
        expired_ids = [
            sid for sid, sess in self._sessions.items() if sess.expires_at_monotonic <= now_monotonic
        ]
        for sid in expired_ids:
            sess = self._sessions.pop(sid)
            current = self._active_by_child.get(sess.child_id)
            if current is not None and current.session_id == sid:
                self._active_by_child.pop(sess.child_id, None)

    def _fallback(self, child_id: str, scene: PackScene, reason: str) -> dict[str, Any]:
        logger.info(
            "live_voice_fallback",
            extra={
                "structured": {
                    "event": "live_voice_fallback",
                    "child_id": child_id,
                    "scene_id": scene.scene_id,
                    "reason": reason,
                }
            },
        )
        return {
            "mode": "OFFLINE_TTS_FALLBACK",
            "reason": reason,
            "fallback_prompt_key": _fallback_prompt_key(scene),
            "scene_id": scene.scene_id,
            "child_id": child_id,
        }

    def mint_live_session(
        self,
        child: ChildProfileV1,
        scene: PackScene,
        *,
        consent_allow_live_voice: bool,
        timer_remaining_sec: int,
        lock_state: LockState,
        quota_allows: bool,
        circuit_breaker_open: bool,
        config: AppConfig,
        use_live_api: bool = False,
        thinking_level: str = "MINIMAL",
        tools: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Mint a constrained Gemini 4 Live session descriptor or return OFFLINE_TTS_FALLBACK."""
        if not consent_allow_live_voice:
            return self._fallback(child.child_id, scene, "CONSENT_REQUIRED")
        if lock_state == LockState.LOCKED:
            return self._fallback(child.child_id, scene, "TIMER_LOCKED")
        if timer_remaining_sec <= 0:
            return self._fallback(child.child_id, scene, "TIMER_EXHAUSTED")
        if not quota_allows:
            return self._fallback(child.child_id, scene, "QUOTA_EXCEEDED")
        if circuit_breaker_open:
            return self._fallback(child.child_id, scene, "CIRCUIT_BREAKER_OPEN")

        # Validate setup before reserving the child's session slot.
        setup = build_live4_setup(
            child,
            scene,
            thinking_level=thinking_level,
            tools=tools,
        )

        ttl_sec = min(int(timer_remaining_sec), MAX_EPHEMERAL_TTL_SEC)
        handshake_expire_sec = min(ttl_sec, HANDSHAKE_EXPIRE_SEC)
        now_monotonic = time.monotonic()
        now_utc = datetime.now(timezone.utc)

        with self._lock:
            self._prune_expired_locked(now_monotonic)
            if child.child_id in self._active_by_child:
                return self._fallback(child.child_id, scene, "CONCURRENT_SESSION_LIMIT")

            session_id = f"lv-{secrets.token_urlsafe(16)}"
            expires_at_utc = (now_utc + timedelta(seconds=ttl_sec)).isoformat().replace(
                "+00:00", "Z"
            )
            handshake_expires_at_utc = (
                now_utc + timedelta(seconds=handshake_expire_sec)
            ).isoformat().replace("+00:00", "Z")
            active = _ActiveSession(
                session_id=session_id,
                child_id=child.child_id,
                scene_id=scene.scene_id,
                expires_at_monotonic=now_monotonic + ttl_sec,
                expires_at_utc=expires_at_utc,
                handshake_expire_sec=handshake_expire_sec,
                uses=1,
            )
            self._active_by_child[child.child_id] = active
            self._sessions[session_id] = active

        ephemeral_token: str | None = None
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if (use_live_api or config.enable_live_ai) and api_key:
            try:
                ephemeral_token = _mint_ephemeral_token_via_genai(
                    api_key=api_key,
                    model=LIVE_MODEL,
                    setup=setup,
                    ttl_sec=ttl_sec,
                    handshake_expire_sec=handshake_expire_sec,
                )
            except Exception as exc:  # pragma: no cover - defensive live API boundary
                self.revoke_session(child.child_id, session_id)
                logger.warning(
                    "live_voice_token_mint_failed",
                    extra={
                        "structured": {
                            "event": "live_voice_token_mint_failed",
                            "child_id": child.child_id,
                            "scene_id": scene.scene_id,
                            "error_type": type(exc).__name__,
                        }
                    },
                )
                return self._fallback(child.child_id, scene, "LIVE_API_UNAVAILABLE")

        logger.info(
            "live_voice_session_minted",
            extra={
                "structured": {
                    "event": "live_voice_session_minted",
                    "child_id": child.child_id,
                    "scene_id": scene.scene_id,
                    "session_id": session_id,
                    "model": LIVE_MODEL,
                    "uses": 1,
                    "handshake_expire_sec": handshake_expire_sec,
                    "expire_in_sec": ttl_sec,
                    "env": config.env,
                    "live_api_token_issued": ephemeral_token is not None,
                }
            },
        )

        descriptor: dict[str, Any] = {
            "mode": "LIVE_4_CONSTRAINED",
            "session_id": session_id,
            "ws_url": CONSTRAINED_WS_URL,
            "model": LIVE_MODEL,
            "uses": 1,
            "handshake_expire_sec": handshake_expire_sec,
            "handshake_expires_at": handshake_expires_at_utc,
            "expire_in_sec": ttl_sec,
            "expires_at": expires_at_utc,
            "setup": setup,
            "child_id": child.child_id,
            "scene_id": scene.scene_id,
        }
        if ephemeral_token is not None:
            descriptor["ephemeral_token"] = ephemeral_token
            descriptor["auth_token"] = ephemeral_token
        return descriptor

    def revoke_session(self, child_id: str, session_id: str) -> bool:
        """Revoke an active live session belonging to child_id."""
        with self._lock:
            self._prune_expired_locked(time.monotonic())
            sess = self._sessions.get(session_id)
            if sess is None or sess.child_id != child_id:
                return False
            self._sessions.pop(session_id, None)
            current = self._active_by_child.get(child_id)
            if current is not None and current.session_id == session_id:
                self._active_by_child.pop(child_id, None)

        logger.info(
            "live_voice_session_revoked",
            extra={
                "structured": {
                    "event": "live_voice_session_revoked",
                    "child_id": child_id,
                    "session_id": session_id,
                }
            },
        )
        return True

    def active_session_count(self, child_id: str | None = None) -> int:
        """Return count of currently active live sessions (overall or for a child)."""
        with self._lock:
            self._prune_expired_locked(time.monotonic())
            if child_id is None:
                return len(self._active_by_child)
            return 1 if child_id in self._active_by_child else 0
