"""ADK runtime & resilient BaseLlm adapter for Mama multi-agent workflows.

Guarantees:
1. Configures `GOOGLE_GENAI_USE_VERTEXAI=FALSE` automatically when a Secret
   Manager `GEMINI_API_KEY` is mounted so custom Cloud Run service accounts
   (`mama-worker-sa`, `mama-parent-agent-sa`) authenticate cleanly without
   project-level Vertex IAM bindings.
2. Executes real ADK `FunctionCall` -> `FunctionTool` -> `FunctionResponse`
   turns on every run (both live Gemini and deterministic fallback), while
   respecting the global daily AI spend circuit-breaker and `store=False` ZDR.
3. Scrubs child PII (`display_name`) before any model invocation.
"""

from __future__ import annotations

import json
import logging
import os
import uuid
from typing import Any, AsyncGenerator, Callable

from google.adk.models._capabilities import LlmCapabilities
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_request import LlmRequest
from google.adk.models.llm_response import LlmResponse
from google.genai import types
from pydantic import PrivateAttr

from src.config import AppConfig, get_config
from src.contracts.models import (
    AGE_MAX_SCENE_SEC,
    AssetKind,
    AssetRef,
    ChildProfileV1,
    ConceptCardV1,
    DailyPackV1,
    DragDropSpec,
    InteractionType,
    LanguageTag,
    MasteryBriefV1,
    ModuleId,
    MusicCue,
    PackScene,
    SortSpec,
    SourceTier,
    TapSpec,
    TraceSpec,
    Verdict,
    VideoCue,
    VoiceTurnSpec,
)
from src.quotas.quota_service import is_circuit_open, record_ai_spend
from src.storage.repository import get_storage

logger = logging.getLogger("mama.agents.runtime")

HELIUM_MODEL_NAME = "gemini-helium"
FALLBACK_FLASH_MODEL = "gemini-2.5-flash"

_MODULE_INTERACTION: dict[ModuleId, InteractionType] = {
    ModuleId.PHONICS_ECHO: InteractionType.VOICE_TURN,
    ModuleId.NUMBER_GRAB: InteractionType.TAP,
    ModuleId.SORT_CLASSIFY: InteractionType.SORT,
    ModuleId.CAUSE_EFFECT: InteractionType.DRAG_DROP,
    ModuleId.STORY_SEQUENCE: InteractionType.DRAG_DROP,
    ModuleId.PATTERN_MAT: InteractionType.TRACE,
    ModuleId.HABITS_EMOTION: InteractionType.TAP,
    ModuleId.BOOK_SCAVENGER: InteractionType.TAP,
}

_LANGUAGE_GREETINGS: dict[LanguageTag, str] = {
    LanguageTag.EN_IN: "Hello {{CHILD_NAME}}! Let's play gently together.",
    LanguageTag.HI_IN: "Namaste {{CHILD_NAME}}! Chalo pyaar se khelte hain.",
    LanguageTag.MR_IN: "Namaskar {{CHILD_NAME}}! Chala aanandane kheluya.",
    LanguageTag.TA_IN: "Vanakkam {{CHILD_NAME}}! Anbaaga vilaiyaadalaam.",
    LanguageTag.TE_IN: "Namaskaram {{CHILD_NAME}}! Premaga aadukundaam.",
    LanguageTag.HINGLISH: "Namaste {{CHILD_NAME}}! Chalo milkar smile ke saath play karein.",
    LanguageTag.TINGLISH: "Namaskaram {{CHILD_NAME}}! Let's play happily together.",
    LanguageTag.TANGLISH: "Vanakkam {{CHILD_NAME}}! Let's explore gently together.",
    LanguageTag.MINGLISH: "Namaskar {{CHILD_NAME}}! Let's learn warmly together.",
}


def ensure_adk_genai_env(config: AppConfig | None = None) -> bool:
    """Configure ADK/google-genai environment for API-key ZDR (`generativelanguage.googleapis.com`).

    Returns True if live Gemini credentials are available for outbound calls.
    Never logs or echoes any secret material.
    """
    _ = config or get_config()
    api_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()
    if api_key:
        os.environ["GOOGLE_GENAI_USE_VERTEXAI"] = "FALSE"
        return True
    return False


def create_genai_client(config: AppConfig | None = None) -> Any:
    """Construct a `google.genai.Client` preferring `GEMINI_API_KEY` (`generativelanguage.googleapis.com`)."""
    from google import genai

    cfg = config or get_config()
    api_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()
    if api_key:
        return genai.Client(api_key=api_key)
    return genai.Client(
        vertexai=True,
        project=cfg.gcp_project,
        location=cfg.vertex_ai_location,
    )


def _make_llm_response(parts: list[types.Part]) -> LlmResponse:
    return LlmResponse(
        content=types.Content(role="model", parts=parts),
        usage_metadata=types.GenerateContentResponseUsageMetadata(
            prompt_token_count=32,
            candidates_token_count=64,
            total_token_count=96,
        ),
    )


def _extract_function_responses(llm_request: LlmRequest) -> dict[str, dict[str, Any]]:
    """Collect `{tool_name: response_dict}` from prior ADK FunctionResponse parts."""
    collected: dict[str, dict[str, Any]] = {}
    for content in llm_request.contents or []:
        for part in content.parts or []:
            fn_resp = getattr(part, "function_response", None)
            if fn_resp is not None and fn_resp.name:
                raw = fn_resp.response
                if isinstance(raw, dict):
                    collected[fn_resp.name] = dict(raw)
                else:
                    collected[fn_resp.name] = {"result": raw}
    return collected


def _build_interaction_spec(
    module: ModuleId,
    focus_object: str,
    focus_phonics: str,
    language: LanguageTag,
) -> Any:
    interaction = _MODULE_INTERACTION[module]
    if interaction == InteractionType.VOICE_TURN:
        return VoiceTurnSpec(
            prompt_key=f"voice_{module.value}_{focus_object[:16]}",
            expected_cues=[focus_object, focus_phonics[:24]],
            language_register=language,
            max_turns=3,
            offline_touch_choices=[focus_object, "sun", "star"],
        )
    if interaction == InteractionType.SORT:
        return SortSpec(
            buckets=["nature", "home"],
            item_bucket_map={focus_object: "nature", "cup": "home"},
            gentle_retry_cue="Let's look closely and sort gently together!",
        )
    if interaction == InteractionType.DRAG_DROP:
        return DragDropSpec(
            draggable_ids=[f"item_{focus_object[:12]}", "item_leaf"],
            drop_zone_map={f"item_{focus_object[:12]}": "zone_1", "item_leaf": "zone_2"},
            gentle_retry_cue="Let's slide it slowly into the warm glowing spot!",
        )
    if interaction == InteractionType.TRACE:
        return TraceSpec(
            glyph=(focus_object[0].upper() if focus_object else "M"),
            stroke_path_svg="M 10 80 L 50 20 L 90 80",
            tolerance_px=30,
            gentle_retry_cue="Follow the glowing dot gently with your finger!",
        )
    return TapSpec(
        target_ids=[focus_object, "leaf", "cloud"],
        correct_target_ids=[focus_object],
        gentle_retry_cue="Try tapping gently one more time, little friend!",
    )


def synthesize_pack_from_agent_context(
    *,
    child: ChildProfileV1,
    active_cards: list[ConceptCardV1],
    date_ist: str,
    attempt: int,
    feedback_reasons: list[str],
    pedagogy_brief: dict[str, Any] | None = None,
    evergreen_hint: dict[str, Any] | None = None,
    media_hint: dict[str, Any] | None = None,
) -> DailyPackV1:
    """Synthesize a schema-valid DailyPackV1 using ADK tool outputs & gate feedback."""
    age_cap = AGE_MAX_SCENE_SEC[child.age_years]
    target_scene_sec = min(
        age_cap,
        60 if child.age_years == 4 else (90 if child.age_years == 5 else 120),
    )
    if "SCENE_DURATION_EXCEEDED" in feedback_reasons:
        target_scene_sec = min(target_scene_sec, max(30, age_cap - 15))

    enabled = list(dict.fromkeys(child.enabled_modules))
    recommended_raw = (pedagogy_brief or {}).get("recommended_modules") or []
    recommended: list[ModuleId] = []
    for mod_val in recommended_raw:
        try:
            mod = ModuleId(mod_val)
            if mod in enabled and mod not in recommended:
                recommended.append(mod)
        except ValueError:
            continue

    for mod in enabled:
        if mod not in recommended:
            recommended.append(mod)

    selected_modules = recommended[:4] or [ModuleId.PHONICS_ECHO]

    card_ids = [card.card_id for card in active_cards]
    objects: list[str] = []
    phonics_cues: list[str] = []
    counting_motifs: list[str] = []
    for card in active_cards:
        objects.extend(card.objects)
        phonics_cues.extend(card.phonics_cues)
        counting_motifs.extend(card.counting_motifs)

    if pedagogy_brief:
        for cue in pedagogy_brief.get("target_phonics_cues") or []:
            if isinstance(cue, str) and cue not in phonics_cues:
                phonics_cues.append(cue)
        for motif in pedagogy_brief.get("target_counting_motifs") or []:
            if isinstance(motif, str) and motif not in counting_motifs:
                counting_motifs.append(motif)

    evg_theme = str((evergreen_hint or {}).get("theme_id") or "")
    evg_keywords = list((evergreen_hint or {}).get("keywords") or [])
    if not objects:
        objects = [w for w in evg_keywords if isinstance(w, str) and 2 <= len(w) <= 16][:4]
    if not objects:
        objects = ["mango", "lotus", "star", "leaf"]
    if not phonics_cues:
        phonics_cues = [f"/{objects[0][0].lower()}/ as in {objects[0]}", "/l/ as in lotus"]
    if not counting_motifs:
        counting_motifs = [f"3 {objects[0]}", "2 stars"]

    verified_assets: list[AssetRef] = []
    for raw_asset in (media_hint or {}).get("assets") or []:
        try:
            asset = AssetRef.model_validate(raw_asset)
            if asset.asset_kind != AssetKind.MICRO_VIDEO:
                verified_assets.append(asset)
        except Exception:
            continue

    music_track_id = str((media_hint or {}).get("music_track_id") or "track_soft_tabla_v1")
    primary_lang = child.preferred_languages[0]
    scenes: list[PackScene] = []

    for idx, module in enumerate(selected_modules):
        obj = objects[idx % len(objects)]
        phonics = phonics_cues[idx % len(phonics_cues)]
        motif = counting_motifs[idx % len(counting_motifs)]
        interaction = _MODULE_INTERACTION[module]

        if module == ModuleId.PHONICS_ECHO:
            template = f"Namaste {{{{CHILD_NAME}}}}! Let's gently listen and say {phonics} together!"
            plain = f"Let's gently listen and say {phonics} together, little friend!"
        elif module == ModuleId.NUMBER_GRAB:
            template = f"{{{{CHILD_NAME}}}}, let's slowly count and tap {motif} together!"
            plain = f"Let's slowly count and tap {motif} together with a smile!"
        else:
            template = f"Curious {{{{CHILD_NAME}}}}, let's gently explore the {obj} together!"
            plain = f"Let's gently explore the {obj} together, little friend!"

        localized: dict[str, str] = {}
        for lang in child.preferred_languages:
            greeting = _LANGUAGE_GREETINGS.get(lang, _LANGUAGE_GREETINGS[LanguageTag.EN_IN])
            localized[lang.value] = f"{greeting} Let's play gently with {obj}!"

        scenes.append(
            PackScene(
                scene_id=f"d{child.curriculum_day_index:03d}_s{idx + 1}_{module.value}",
                module=module,
                interaction=interaction,
                mama_prompt=plain,
                mama_prompt_template=template,
                localized_prompts=localized,
                media_assets=verified_assets[:2],
                concept_card_ids=card_ids[:4],
                max_sec=target_scene_sec,
                wrap_safe=True,
                interaction_spec=_build_interaction_spec(module, obj, phonics, primary_lang),
                music_cue=MusicCue(track_asset_id=music_track_id, loudness_lufs=-16.0),
                video_cue=(
                    VideoCue(
                        video_asset_id="vid_gentle_intro_v1",
                        duration_sec=8,
                        autoplay=False,
                        trigger_action="tap_to_watch",
                        captions_text=f"Look gently at the {obj}!",
                    )
                    if idx == 0
                    else None
                ),
            )
        )

    theme_id = "family_book_concepts" if active_cards else (evg_theme or "daily_gentle_play")
    pack_id = (
        f"pack_{child.child_id}_d{child.curriculum_day_index:03d}"
        f"_a{attempt}_{uuid.uuid4().hex[:6]}"
    )
    return DailyPackV1(
        pack_id=pack_id,
        date_ist=date_ist,
        day_index=child.curriculum_day_index,
        age_years=child.age_years,
        source_tier=SourceTier.PERSONALIZED if active_cards else SourceTier.EVERGREEN,
        theme_id=theme_id[:64],
        cap_minutes=child.cap_minutes,
        modules_used=selected_modules,
        scenes=scenes,
        parent_agent_verdict=Verdict.APPROVED,
    )


class MamaAgenticLlm(BaseLlm):
    """ADK `BaseLlm` driving tool calls + live Gemini (`store=False`) with safe fallback."""

    persona: str = "pack_planner"
    use_live_model: bool = False

    _config: AppConfig = PrivateAttr()
    _context_getter: Callable[[], dict[str, Any]] = PrivateAttr()

    def __init__(
        self,
        *,
        model: str = HELIUM_MODEL_NAME,
        persona: str = "pack_planner",
        use_live_model: bool = False,
        config: AppConfig | None = None,
        context_getter: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(model=model)
        self.persona = persona
        self.use_live_model = use_live_model
        self._config = config or get_config()
        self._context_getter = context_getter or (lambda: {})

    @property
    def capabilities(self) -> LlmCapabilities:
        return LlmCapabilities(output_schema_and_tools=True)

    def _can_call_live_gemini(self) -> bool:
        if not (self.use_live_model and self._config.enable_live_ai):
            return False
        ensure_adk_genai_env(self._config)
        try:
            if is_circuit_open(get_storage(), config=self._config):
                logger.warning("adk_live_skipped_circuit_breaker_open")
                return False
        except Exception:
            pass
        return True

    def _try_live_json_generation(self, prompt: str, schema_cls: type[ Any ] | None = None) -> str | None:
        """Attempt ZDR (`store=False`) Gemini generation, trying helium then flash."""
        if not self._can_call_live_gemini():
            return None

        client = create_genai_client(self._config)
        api_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()
        is_vertex_express = api_key.startswith("AQ.")
        candidate_models = [self.model]
        if FALLBACK_FLASH_MODEL not in candidate_models:
            candidate_models.append(FALLBACK_FLASH_MODEL)

        for model_name in candidate_models:
            try:
                if hasattr(client, "interactions") and schema_cls is None and not is_vertex_express:
                    interaction = client.interactions.create(
                        model=model_name,
                        input=prompt,
                        store=False,
                    )
                    txt = getattr(interaction, "output_text", None) or ""
                else:
                    # Validate via Pydantic model_validate_json after generation so dict[str, str]
                    # fields (additionalProperties) never trigger google-genai schema ValueError!
                    resp = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json",
                            temperature=0.2,
                        ),
                    )
                    txt = resp.text or ""
                if txt.strip():
                    try:
                        record_ai_spend(get_storage(), 250, config=self._config)
                    except Exception:
                        pass
                    return txt
            except Exception as exc:
                logger.info(
                    "adk_live_model_attempt_fallback",
                    extra={
                        "structured": {
                            "persona": self.persona,
                            "model": model_name,
                            "error_type": type(exc).__name__,
                        }
                    },
                )
        return None

    async def generate_content_async(
        self,
        llm_request: LlmRequest,
        stream: bool = False,
    ) -> AsyncGenerator[LlmResponse, None]:
        del stream
        ctx = self._context_getter()
        tool_responses = _extract_function_responses(llm_request)

        if self.persona == "mastery_analyst":
            if "read_child_telemetry" not in tool_responses:
                parts = [
                    types.Part.from_function_call(
                        name="read_child_telemetry",
                        args={
                            "family_id": str(ctx["family_id"]),
                            "child_id": str(ctx["child_id"]),
                        },
                    ),
                    types.Part.from_function_call(
                        name="fetch_family_concept_cards",
                        args={"family_id": str(ctx["family_id"])},
                    ),
                ]
                yield LlmResponse(content=types.Content(role="model", parts=parts))
                return

            telem = tool_responses.get("read_child_telemetry", {})
            cards_info = tool_responses.get("fetch_family_concept_cards", {})
            child: ChildProfileV1 = ctx["child"]

            live_prompt = (
                f"Synthesize a PII-free MasteryBriefV1 JSON for opaque child_id={child.child_id}, "
                f"age_years={child.age_years}, curriculum_day_index={child.curriculum_day_index}, "
                f"enabled_modules={[m.value for m in child.enabled_modules]}, "
                f"telemetry={json.dumps(telem)}, concept_cards={json.dumps(cards_info)}."
            )
            live_json = self._try_live_json_generation(live_prompt, MasteryBriefV1)
            if live_json:
                try:
                    validated = MasteryBriefV1.model_validate_json(live_json)
                    yield LlmResponse(
                        content=types.Content(
                            role="model",
                            parts=[types.Part.from_text(text=validated.model_dump_json())],
                        )
                    )
                    return
                except Exception:
                    pass

            struggling = [
                ModuleId(m)
                for m in (telem.get("struggling_modules") or [])
                if m in {x.value for x in child.enabled_modules}
            ]
            mastered = [
                ModuleId(m)
                for m in (telem.get("mastered_modules") or [])
                if m in {x.value for x in child.enabled_modules}
            ]
            recommended: list[ModuleId] = []
            for mod in [*struggling, *child.enabled_modules]:
                if mod not in recommended:
                    recommended.append(mod)

            brief = MasteryBriefV1(
                child_id=child.child_id,
                age_years=child.age_years,
                curriculum_day_index=child.curriculum_day_index,
                mastered_modules=mastered[:4],
                struggling_modules=struggling[:4],
                recommended_modules=recommended[:4],
                target_phonics_cues=list(cards_info.get("phonics_cues") or [])[:6],
                target_counting_motifs=list(cards_info.get("counting_motifs") or [])[:6],
                gentle_scaffolding_note=(
                    "Prioritize calm multimodal scaffolding on struggling modules "
                    "and weave derived family concept motifs without verbatim quotes."
                ),
            )
            yield LlmResponse(
                content=types.Content(
                    role="model",
                    parts=[types.Part.from_text(text=brief.model_dump_json())],
                )
            )
            return

        if self.persona == "pack_planner":
            child = ctx["child"]
            attempt = int(ctx.get("attempt", 0))
            feedback_reasons = list(ctx.get("gate_feedback", []))
            primary_mod = (
                child.enabled_modules[0].value
                if child.enabled_modules
                else ModuleId.PHONICS_ECHO.value
            )

            # Request tool calls at the start of this planner turn if not yet called in this turn.
            turn_marker = f"query_evergreen_templates"
            # Check only the latest user/tool tail since LoopAgent shares session history across iterations!
            called_in_current_iteration = False
            for content in reversed(llm_request.contents or []):
                if content.role == "model":
                    # If the most recent model event already returned JSON text (previous loop iteration), stop scanning!
                    has_text = any(getattr(p, "text", None) for p in (content.parts or []))
                    if has_text:
                        break
                for part in content.parts or []:
                    fn_resp = getattr(part, "function_response", None)
                    if fn_resp is not None and fn_resp.name == turn_marker:
                        called_in_current_iteration = True
                        break
                if called_in_current_iteration:
                    break

            if not called_in_current_iteration:
                parts = [
                    types.Part.from_function_call(
                        name="query_evergreen_templates",
                        args={
                            "age_years": int(child.age_years),
                            "day_index": int(child.curriculum_day_index),
                        },
                    ),
                    types.Part.from_function_call(
                        name="select_verified_media_assets",
                        args={"module_id": primary_mod},
                    ),
                ]
                yield LlmResponse(content=types.Content(role="model", parts=parts))
                return

            candidate_override = ctx.get("candidate_override")
            ctx["attempt"] = attempt + 1
            if candidate_override is not None:
                override_pack: DailyPackV1 = candidate_override(attempt, list(feedback_reasons))
                yield LlmResponse(
                    content=types.Content(
                        role="model",
                        parts=[types.Part.from_text(text=override_pack.model_dump_json())],
                    )
                )
                return

            active_cards: list[ConceptCardV1] = ctx.get("active_cards", [])
            date_ist = str(ctx["date_ist"])
            pedagogy_brief = ctx.get("pedagogy_brief")
            evg_hint = tool_responses.get("query_evergreen_templates", {})
            media_hint = tool_responses.get("select_verified_media_assets", {})

            if self._can_call_live_gemini():
                concept_summary = [
                    {
                        "card_id": c.card_id,
                        "objects": c.objects[:6],
                        "phonics_cues": c.phonics_cues[:4],
                        "counting_motifs": c.counting_motifs[:4],
                    }
                    for c in active_cards
                ]
                live_prompt = (
                    f"Plan a warm, gentle DailyPackV1 JSON for age {child.age_years}, "
                    f"date_ist={date_ist}, day_index={child.curriculum_day_index}, "
                    f"cap_minutes={child.cap_minutes}. "
                    f"Allowed modules ONLY: {[m.value for m in child.enabled_modules]}. "
                    f"Use {{{{CHILD_NAME}}}} placeholder in mama_prompt_template (NEVER real names). "
                    f"Max scene duration <= {AGE_MAX_SCENE_SEC[child.age_years]}s; music loudness_lufs <= -14.0; "
                    f"video autoplay MUST be false; zero streaks/lootboxes/scary words. "
                    f"Pedagogy brief: {json.dumps(pedagogy_brief or {})}. "
                    f"Concept cards (never quote source sentences): {json.dumps(concept_summary)}. "
                    f"Prior Parent Gate feedback to fix immediately: {feedback_reasons}."
                )
                live_json = self._try_live_json_generation(live_prompt, DailyPackV1)
                if live_json:
                    try:
                        live_pack = DailyPackV1.model_validate_json(live_json)
                        if set(live_pack.modules_used).issubset(set(child.enabled_modules)):
                            yield LlmResponse(
                                content=types.Content(
                                    role="model",
                                    parts=[types.Part.from_text(text=live_pack.model_dump_json())],
                                )
                            )
                            return
                    except Exception:
                        pass

            synthesized = synthesize_pack_from_agent_context(
                child=child,
                active_cards=active_cards,
                date_ist=date_ist,
                attempt=attempt,
                feedback_reasons=feedback_reasons,
                pedagogy_brief=pedagogy_brief,
                evergreen_hint=evg_hint,
                media_hint=media_hint,
            )
            yield LlmResponse(
                content=types.Content(
                    role="model",
                    parts=[types.Part.from_text(text=synthesized.model_dump_json())],
                )
            )
            return

        if self.persona == "book_ingest":
            if "mine_sanitized_book_concepts" not in tool_responses:
                yield LlmResponse(
                    content=types.Content(
                        role="model",
                        parts=[
                            types.Part.from_function_call(
                                name="mine_sanitized_book_concepts",
                                args={"job_id": str(ctx.get("job_id", "job"))},
                            )
                        ],
                    )
                )
                return

            mined = tool_responses.get("mine_sanitized_book_concepts", {})
            raw_text: str | None = ctx.get("raw_text")
            image_bytes: bytes | None = ctx.get("image_bytes")
            if self._can_call_live_gemini() and (raw_text or image_bytes):
                try:
                    client = create_genai_client(self._config)
                    prompt = (
                        "Extract ONLY derived, copyright-safe early-childhood (ages 4-6) concept labels "
                        "as JSON with keys: objects (list of short nouns), phonics_cues (list of short "
                        "'/x/ as in word' cues), counting_motifs (list of short '<n> <noun>' motifs). "
                        "NEVER quote or copy sentences from the source material."
                    )
                    contents_list: list[Any] = [prompt]
                    if raw_text:
                        contents_list.append(raw_text[:8000])
                    if image_bytes:
                        contents_list.append(
                            types.Part.from_bytes(data=image_bytes, mime_type="image/png")
                        )
                    for model_name in (self.model, FALLBACK_FLASH_MODEL):
                        try:
                            resp = client.models.generate_content(
                                model=model_name,
                                contents=contents_list,
                                config=types.GenerateContentConfig(
                                    response_mime_type="application/json",
                                    temperature=0.1,
                                ),
                            )
                            if resp.text and resp.text.strip():
                                record_ai_spend(get_storage(), 200, config=self._config)
                                yield LlmResponse(
                                    content=types.Content(
                                        role="model",
                                        parts=[types.Part.from_text(text=resp.text)],
                                    )
                                )
                                return
                        except Exception:
                            continue
                except Exception:
                    pass

            fallback_payload = {
                "objects": list(mined.get("objects") or []),
                "phonics_cues": list(mined.get("phonics_cues") or []),
                "counting_motifs": list(mined.get("counting_motifs") or []),
            }
            yield LlmResponse(
                content=types.Content(
                    role="model",
                    parts=[types.Part.from_text(text=json.dumps(fallback_payload))],
                )
            )
            return

        yield LlmResponse(
            content=types.Content(
                role="model",
                parts=[types.Part.from_text(text="{}")],
            )
        )
