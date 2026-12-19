"""Bounded ADK-style daily pack planner with A2A Parent Gate and Evergreen fallback."""

from __future__ import annotations

import logging
import uuid
from typing import Any, Callable

from src.config import AppConfig, get_config
from src.contracts.models import (
    AGE_MAX_SCENE_SEC,
    A2AParentGateResultV1,
    A2AParentGateTaskV1,
    AssetRef,
    ChildProfileV1,
    ConceptCardV1,
    DailyPackV1,
    DragDropSpec,
    IngestionStatus,
    InteractionType,
    LanguageTag,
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
from src.parent_agent.evaluator import evaluate_pack_task
from src.parent_agent.store import QuarantineStore, get_quarantine_store

logger = logging.getLogger("mama.pack_planner")

HELIUM_MODEL_NAME = "gemini-helium"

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


def _default_evergreen_fallback(
    age_years: int,
    day_index: int,
    *,
    date_ist: str = "2026-12-19",
    cap_minutes: int = 15,
) -> DailyPackV1:
    """Deterministic safe Evergreen fallback pack so the child is never blocked."""
    safe_age: Any = age_years if age_years in (4, 5, 6) else 5
    age_cap = AGE_MAX_SCENE_SEC[safe_age]
    scene_sec = min(age_cap, 60 if safe_age == 4 else 90)
    scenes = [
        PackScene(
            scene_id=f"evg_d{day_index}_s1",
            module=ModuleId.PHONICS_ECHO,
            interaction=InteractionType.VOICE_TURN,
            mama_prompt="Let's gently say the happy morning sound together, little friend!",
            mama_prompt_template="Namaste {{CHILD_NAME}}! Let's gently say the happy sound together.",
            localized_prompts={
                LanguageTag.EN_IN.value: "Let's gently say the sound /m/ as in mango together!",
                LanguageTag.HINGLISH.value: "Chalo {{CHILD_NAME}}, pyaar se /m/ sound bolte hain!",
            },
            max_sec=scene_sec,
            wrap_safe=True,
            interaction_spec=VoiceTurnSpec(
                prompt_key="evergreen_phonics_m",
                expected_cues=["mango", "mmm"],
                language_register=LanguageTag.EN_IN,
                max_turns=3,
                offline_touch_choices=["mango", "moon", "milk"],
            ),
            music_cue=MusicCue(track_asset_id="track_calm_morning_v1", loudness_lufs=-16.0),
        ),
        PackScene(
            scene_id=f"evg_d{day_index}_s2",
            module=ModuleId.NUMBER_GRAB,
            interaction=InteractionType.TAP,
            mama_prompt="Look closely and gently tap three bright stars together!",
            mama_prompt_template="{{CHILD_NAME}}, look closely and gently tap three bright stars!",
            localized_prompts={
                LanguageTag.EN_IN.value: "Let's count slowly: one, two, three shining stars!",
            },
            max_sec=scene_sec,
            wrap_safe=True,
            interaction_spec=TapSpec(
                target_ids=["star_1", "star_2", "star_3", "cloud_1"],
                correct_target_ids=["star_1", "star_2", "star_3"],
                gentle_retry_cue="Try tapping gently and counting slowly together!",
            ),
            video_cue=VideoCue(
                video_asset_id="vid_count_stars_v1",
                duration_sec=8,
                autoplay=False,
                trigger_action="tap_to_watch",
                captions_text="Count gently: one, two, three stars!",
            ),
        ),
    ]
    return DailyPackV1(
        pack_id=f"evergreen_a{safe_age}_d{day_index:03d}",
        date_ist=date_ist,
        day_index=day_index,
        age_years=safe_age,
        source_tier=SourceTier.EVERGREEN,
        theme_id="evergreen_gentle_start",
        cap_minutes=cap_minutes,
        modules_used=[ModuleId.PHONICS_ECHO, ModuleId.NUMBER_GRAB],
        scenes=scenes,
        parent_agent_verdict=Verdict.APPROVED,
    )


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


def _build_deterministic_pack(
    child: ChildProfileV1,
    active_cards: list[ConceptCardV1],
    *,
    date_ist: str,
    attempt: int,
    feedback_reasons: list[str],
) -> DailyPackV1:
    """Construct a schema-valid, IP-safe, age-banded candidate DailyPackV1."""
    age_cap = AGE_MAX_SCENE_SEC[child.age_years]
    target_scene_sec = min(age_cap, 60 if child.age_years == 4 else (90 if child.age_years == 5 else 120))
    if "SCENE_DURATION_EXCEEDED" in feedback_reasons:
        target_scene_sec = min(target_scene_sec, max(30, age_cap - 15))

    enabled = list(dict.fromkeys(child.enabled_modules))
    selected_modules = enabled[:4]
    if not selected_modules:
        selected_modules = [ModuleId.PHONICS_ECHO]

    card_ids = [card.card_id for card in active_cards]
    objects: list[str] = []
    phonics_cues: list[str] = []
    counting_motifs: list[str] = []
    for card in active_cards:
        objects.extend(card.objects)
        phonics_cues.extend(card.phonics_cues)
        counting_motifs.extend(card.counting_motifs)

    if not objects:
        objects = ["mango", "lotus", "star", "leaf"]
    if not phonics_cues:
        phonics_cues = ["/m/ as in mango", "/l/ as in lotus"]
    if not counting_motifs:
        counting_motifs = ["3 mangoes", "2 stars"]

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
                concept_card_ids=card_ids[:4],
                max_sec=target_scene_sec,
                wrap_safe=True,
                interaction_spec=_build_interaction_spec(module, obj, phonics, primary_lang),
                music_cue=MusicCue(track_asset_id="track_soft_tabla_v1", loudness_lufs=-16.0),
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

    pack_id = f"pack_{child.child_id}_d{child.curriculum_day_index:03d}_a{attempt}_{uuid.uuid4().hex[:6]}"
    return DailyPackV1(
        pack_id=pack_id,
        date_ist=date_ist,
        day_index=child.curriculum_day_index,
        age_years=child.age_years,
        source_tier=SourceTier.PERSONALIZED if active_cards else SourceTier.EVERGREEN,
        theme_id="family_book_concepts" if active_cards else "daily_gentle_play",
        cap_minutes=child.cap_minutes,
        modules_used=selected_modules,
        scenes=scenes,
        parent_agent_verdict=Verdict.APPROVED,
    )


def _plan_with_live_gemini(
    child: ChildProfileV1,
    active_cards: list[ConceptCardV1],
    *,
    date_ist: str,
    feedback_reasons: list[str],
    config: AppConfig,
) -> DailyPackV1 | None:
    """Invoke gemini-helium via google-genai (vertexai=True, store=False) for planning."""
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(
            vertexai=True,
            project=config.gcp_project,
            location=config.vertex_ai_location,
        )
        concept_summary = [
            {
                "card_id": c.card_id,
                "objects": c.objects[:6],
                "phonics_cues": c.phonics_cues[:4],
                "counting_motifs": c.counting_motifs[:4],
            }
            for c in active_cards
        ]
        prompt = (
            f"Plan a warm, gentle DailyPackV1 JSON for age {child.age_years}, date {date_ist}, "
            f"day {child.curriculum_day_index}, cap_minutes {child.cap_minutes}. "
            f"Allowed modules: {[m.value for m in child.enabled_modules]}. "
            f"Use {{{{CHILD_NAME}}}} in mama_prompt_template (never real child names). "
            f"Weave ONLY these derived concept cards (no raw book quotes): {concept_summary}. "
            f"Prior gate feedback to fix: {feedback_reasons}."
        )

        if hasattr(client, "interactions"):
            interaction = client.interactions.create(
                model=HELIUM_MODEL_NAME,
                input=prompt,
                store=False,
            )
            raw_json = getattr(interaction, "output_text", None) or ""
        else:
            response = client.models.generate_content(
                model=HELIUM_MODEL_NAME,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.2,
                ),
            )
            raw_json = response.text or ""

        if not raw_json.strip():
            return None
        return DailyPackV1.model_validate_json(raw_json)
    except Exception as exc:
        logger.warning(
            "live_pack_planner_fallback",
            extra={"structured": {"error_type": type(exc).__name__}},
        )
        return None


def _collect_media_metadata(pack: DailyPackV1) -> list[AssetRef]:
    assets: list[AssetRef] = []
    seen: set[str] = set()
    for scene in pack.scenes:
        for asset in scene.media_assets:
            if asset.asset_id not in seen:
                seen.add(asset.asset_id)
                assets.append(asset)
    return assets


def _enqueue_quarantined(
    store: QuarantineStore,
    *,
    family_id: str,
    task_id: str,
    pack: DailyPackV1,
    gate_result: A2AParentGateResultV1,
) -> None:
    store.put_item(
        family_id,
        gate_result.pack_verdict.artifact_id,
        task_id=task_id,
        pack_id=pack.pack_id,
        verdict=Verdict.QUARANTINED,
        reasons=gate_result.pack_verdict.reasons,
        confidence=gate_result.pack_verdict.confidence,
        content_snapshot={
            "pack_id": pack.pack_id,
            "date_ist": pack.date_ist,
            "scene_count": len(pack.scenes),
        },
    )
    for sv, scene in zip(gate_result.scene_verdicts, pack.scenes, strict=False):
        if sv.verdict == Verdict.QUARANTINED:
            store.put_item(
                family_id,
                sv.artifact_id,
                task_id=task_id,
                pack_id=pack.pack_id,
                scene_id=scene.scene_id,
                verdict=Verdict.QUARANTINED,
                reasons=sv.reasons,
                confidence=sv.confidence,
                content_snapshot={
                    "scene_id": scene.scene_id,
                    "module": scene.module.value,
                    "mama_prompt": scene.mama_prompt,
                },
            )


def plan_daily_pack(
    child: ChildProfileV1,
    concept_cards: list[ConceptCardV1],
    *,
    date_ist: str,
    fallback_pack_provider: Callable[[int, int], DailyPackV1] | None = None,
    use_live_model: bool = False,
    max_retries: int = 2,
    config: AppConfig | None = None,
    quarantine_store: QuarantineStore | None = None,
    candidate_override: Callable[[int, list[str]], DailyPackV1] | None = None,
) -> tuple[DailyPackV1, A2AParentGateResultV1, bool]:
    """Plan, gate, and retry a DailyPackV1, falling back to Evergreen when unsafe/quarantined.

    Returns `(selected_pack, gate_result, used_fallback)`.
    """
    resolved_config = config or get_config()
    resolved_quarantine = quarantine_store or get_quarantine_store()
    active_cards = [c for c in concept_cards if c.status != IngestionStatus.DELETED]

    # Gather union of source 5-gram hashes for verbatim book-text blocking.
    blocked_hashes: list[str] = []
    seen_hashes: set[str] = set()
    for card in concept_cards:
        for h in card.source_ngram_hashes:
            lh = h.lower()
            if lh not in seen_hashes:
                seen_hashes.add(lh)
                blocked_hashes.append(lh)

    feedback_reasons: list[str] = []
    last_result: A2AParentGateResultV1 | None = None
    last_pack: DailyPackV1 | None = None
    last_task_id = ""

    bounded_retries = max(0, min(max_retries, 5))
    for attempt in range(bounded_retries + 1):
        candidate: DailyPackV1 | None = None
        if candidate_override is not None:
            candidate = candidate_override(attempt, list(feedback_reasons))
        elif use_live_model and resolved_config.enable_live_ai:
            candidate = _plan_with_live_gemini(
                child,
                active_cards,
                date_ist=date_ist,
                feedback_reasons=feedback_reasons,
                config=resolved_config,
            )

        if candidate is None:
            candidate = _build_deterministic_pack(
                child,
                active_cards,
                date_ist=date_ist,
                attempt=attempt,
                feedback_reasons=feedback_reasons,
            )

        # Enforce child.enabled_modules strictly at planning layer as well.
        allowed_set = set(child.enabled_modules)
        if not set(candidate.modules_used).issubset(allowed_set):
            candidate = _build_deterministic_pack(
                child,
                active_cards,
                date_ist=date_ist,
                attempt=attempt,
                feedback_reasons=feedback_reasons + ["DISALLOWED_MODULE"],
            )

        last_task_id = f"gate_{uuid.uuid4().hex[:12]}"
        task = A2AParentGateTaskV1(
            task_id=last_task_id,
            family_id=child.family_id,
            child_id=child.child_id,
            candidate_pack=candidate,
            source_ngram_hashes=blocked_hashes,
            media_metadata=_collect_media_metadata(candidate),
        )
        gate_result = evaluate_pack_task(
            task,
            config=resolved_config,
            use_live_model=use_live_model,
        )
        last_result = gate_result
        last_pack = candidate

        verdict = gate_result.pack_verdict.verdict
        if verdict == Verdict.APPROVED:
            approved_pack = candidate.model_copy(
                update={
                    "parent_agent_verdict": Verdict.APPROVED,
                    "scene_verdicts": gate_result.scene_verdicts,
                },
                deep=True,
            )
            return approved_pack, gate_result, False

        if verdict == Verdict.QUARANTINED:
            _enqueue_quarantined(
                resolved_quarantine,
                family_id=child.family_id,
                task_id=last_task_id,
                pack=candidate,
                gate_result=gate_result,
            )
            break

        # REJECTED -> collect feedback and retry within budget.
        feedback_reasons = list(gate_result.pack_verdict.reasons)

    assert last_result is not None and last_pack is not None

    # Child is NEVER blocked: serve Evergreen fallback pack.
    if fallback_pack_provider is not None:
        fallback = fallback_pack_provider(child.age_years, child.curriculum_day_index)
    else:
        fallback = _default_evergreen_fallback(
            child.age_years,
            child.curriculum_day_index,
            date_ist=date_ist,
            cap_minutes=child.cap_minutes,
        )

    logger.info(
        "pack_planner_used_evergreen_fallback",
        extra={
            "structured": {
                "child_id": child.child_id,
                "verdict": last_result.pack_verdict.verdict.value,
                "fallback_pack_id": fallback.pack_id,
            }
        },
    )
    return fallback, last_result, True
