"""Deterministic 540-pack evergreen curriculum factory and child hydration helper."""

from __future__ import annotations

import re
from datetime import date, timedelta

from src.contracts.models import (
    AGE_MAX_SCENE_SEC,
    AgeYears,
    AnimationCue,
    AssetRef,
    ChildProfileV1,
    DailyPackV1,
    DragDropSpec,
    InteractionSpec,
    InteractionType,
    LanguageTag,
    ModuleId,
    MusicCue,
    PackScene,
    ParentAuditEvent,
    SortSpec,
    SourceTier,
    TapSpec,
    TraceSpec,
    Verdict,
    VideoCue,
    VoiceTurnSpec,
)
from src.evergreen.themes import THEMES, ThemeSpec, build_localized_prompts

_BASE_DATE = date(2026, 1, 1)
_DAYS_PER_AGE = 180
_AGE_BANDS: tuple[AgeYears, ...] = (4, 5, 6)
_ALL_MODULES: tuple[ModuleId, ...] = tuple(ModuleId)
_CHILD_NAME_TOKEN = "{{CHILD_NAME}}"
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")

_GLYPH_STROKES: dict[str, str] = {
    "A": "M40 160 L80 40 L120 160 M56 120 L104 120",
    "B": "M40 40 L40 160 M40 40 C100 40 100 96 40 96 M40 96 C108 96 108 160 40 160",
    "C": "M118 58 C88 30 40 48 40 100 C40 152 88 170 118 142",
    "D": "M40 40 L40 160 M40 40 C116 40 116 160 40 160",
    "E": "M110 40 L40 40 L40 160 L110 160 M40 100 L96 100",
    "F": "M110 40 L40 40 L40 160 M40 100 L94 100",
    "G": "M116 62 C88 32 40 48 40 100 C40 152 88 168 118 140 L118 104 L82 104",
    "H": "M40 40 L40 160 M116 40 L116 160 M40 100 L116 100",
    "I": "M56 40 L100 40 M78 40 L78 160 M56 160 L100 160",
    "J": "M96 40 L96 130 C96 162 46 162 46 132",
    "K": "M44 40 L44 160 M112 40 L44 104 L114 160",
    "L": "M44 40 L44 160 L112 160",
    "M": "M32 160 L32 40 L80 110 L128 40 L128 160",
    "N": "M40 160 L40 40 L116 160 L116 40",
    "O": "M80 40 C124 40 124 160 80 160 C36 160 36 40 80 40",
    "P": "M44 160 L44 40 C112 40 112 104 44 104",
    "Q": "M80 40 C124 40 124 156 80 156 C36 156 36 40 80 40 M88 130 L122 164",
    "R": "M44 160 L44 40 C112 40 112 100 44 100 M74 100 L114 160",
    "S": "M112 58 C88 30 42 46 46 74 C52 104 114 96 114 132 C114 164 60 172 40 144",
    "T": "M36 40 L124 40 M80 40 L80 160",
    "U": "M42 40 L42 120 C42 164 118 164 118 120 L118 40",
    "V": "M38 40 L80 160 L122 40",
    "W": "M28 40 L52 160 L80 90 L108 160 L132 40",
    "X": "M40 40 L118 160 M118 40 L40 160",
    "Y": "M40 40 L80 100 L120 40 M80 100 L80 160",
    "Z": "M40 40 L118 40 L40 160 L118 160",
}


def _index_assets(shared_assets: list[AssetRef]) -> dict[str, AssetRef]:
    return {asset.asset_id: asset for asset in shared_assets}


def _pick_interaction(age: AgeYears, module: ModuleId) -> InteractionType:
    """Select age-appropriate interaction mode matching scaffolded bands."""
    if age == 4:
        if module in (ModuleId.PHONICS_ECHO, ModuleId.HABITS_EMOTION, ModuleId.STORY_SEQUENCE):
            return InteractionType.VOICE_TURN
        if module in (ModuleId.SORT_CLASSIFY, ModuleId.PATTERN_MAT):
            return InteractionType.SORT
        return InteractionType.TAP

    if age == 5:
        if module == ModuleId.PHONICS_ECHO:
            return InteractionType.VOICE_TURN
        if module in (ModuleId.SORT_CLASSIFY,):
            return InteractionType.SORT
        if module in (ModuleId.STORY_SEQUENCE, ModuleId.PATTERN_MAT, ModuleId.CAUSE_EFFECT):
            return InteractionType.DRAG_DROP
        return InteractionType.TAP

    # Age 6 Builder
    if module in (ModuleId.PHONICS_ECHO,):
        return InteractionType.TRACE
    if module in (ModuleId.CAUSE_EFFECT, ModuleId.STORY_SEQUENCE):
        return InteractionType.DRAG_DROP
    if module == ModuleId.SORT_CLASSIFY:
        return InteractionType.SORT
    if module == ModuleId.HABITS_EMOTION:
        return InteractionType.VOICE_TURN
    if module == ModuleId.BOOK_SCAVENGER:
        return InteractionType.TAP
    return InteractionType.TRACE if module == ModuleId.PATTERN_MAT else InteractionType.TAP


def _scene_max_sec(age: AgeYears, module: ModuleId, scene_idx: int) -> int:
    """Respect strict per-age ceiling (4: <=90, 5: <=120, 6: <=180)."""
    ceiling = AGE_MAX_SCENE_SEC[age]
    if age == 4:
        base = 65 + (scene_idx % 3) * 10
        if module in (ModuleId.STORY_SEQUENCE, ModuleId.CAUSE_EFFECT):
            base = 85
        return min(ceiling, base)
    if age == 5:
        base = 90 + (scene_idx % 3) * 12
        if module in (ModuleId.STORY_SEQUENCE, ModuleId.CAUSE_EFFECT):
            base = 115
        return min(ceiling, base)
    base = 120 + (scene_idx % 4) * 15
    if module in (ModuleId.CAUSE_EFFECT, ModuleId.BOOK_SCAVENGER, ModuleId.STORY_SEQUENCE):
        base = 165
    return min(ceiling, base)


def _count_for(age: AgeYears, day_index: int, scene_idx: int) -> int:
    if age == 4:
        return ((day_index + scene_idx) % 5) + 1
    if age == 5:
        return ((day_index + scene_idx) % 10) + 1
    return ((day_index + scene_idx) % 20) + 1


def _build_interaction_spec(
    interaction: InteractionType,
    module: ModuleId,
    theme: ThemeSpec,
    age: AgeYears,
    count: int,
) -> InteractionSpec:
    if interaction == InteractionType.TAP:
        targets = list(theme.objects[: min(4, len(theme.objects))])
        if module == ModuleId.NUMBER_GRAB:
            correct_targets = [f"{theme.counting_motif}_{i}" for i in range(1, min(count, 4) + 1)]
            distractor = (
                "leaf"
                if "cloud" in theme.counting_motif or "cloud" in theme.objects[:2]
                else "cloud"
            )
            return TapSpec(
                target_ids=[*correct_targets, distractor],
                correct_target_ids=correct_targets,
                gentle_retry_cue=f"Count slowly with Mama up to {count} {theme.counting_motif}.",
            )
        if module == ModuleId.BOOK_SCAVENGER:
            return TapSpec(
                target_ids=[f"clue_{theme.objects[0]}", f"clue_{theme.objects[1]}", "clue_try_again"],
                correct_target_ids=[f"clue_{theme.objects[0]}"],
                gentle_retry_cue="Peek closely at your picture page and tap when you spot it!",
            )
        return TapSpec(
            target_ids=targets,
            correct_target_ids=[targets[0]],
            gentle_retry_cue="Try tapping the bright picture gently one more time!",
        )

    if interaction == InteractionType.DRAG_DROP:
        if module == ModuleId.STORY_SEQUENCE:
            steps = [f"step_{i + 1}" for i in range(len(theme.story_beats))]
            return DragDropSpec(
                draggable_ids=steps,
                drop_zone_map={step: f"slot_{i + 1}" for i, step in enumerate(steps)},
                gentle_retry_cue="What happened first? Slide that card to slot 1!",
            )
        if module == ModuleId.CAUSE_EFFECT:
            return DragDropSpec(
                draggable_ids=["cause_action", "distractor_cloud"],
                drop_zone_map={"cause_action": "effect_box"},
                gentle_retry_cue=f"Let's see what happens when we: {theme.cause_effect_pair[0]}.",
            )
        items = list(theme.objects[:3])
        return DragDropSpec(
            draggable_ids=items,
            drop_zone_map={item: f"mat_slot_{i + 1}" for i, item in enumerate(items)},
            gentle_retry_cue="Follow the pattern colors and slide the next piece onto the mat.",
        )

    if interaction == InteractionType.SORT:
        b0, b1 = theme.sort_buckets
        return SortSpec(
            buckets=[b0, b1],
            item_bucket_map={item: theme.sort_buckets[b_idx] for item, b_idx in theme.sort_items},
            gentle_retry_cue=f"Check whether each piece belongs in {b0.replace('_', ' ')} or {b1.replace('_', ' ')}.",
        )

    if interaction == InteractionType.TRACE:
        glyph = theme.phonics_letter if module == ModuleId.PHONICS_ECHO else str(count % 10 or 8)
        stroke = _GLYPH_STROKES.get(glyph, "M40 100 C40 40 120 40 120 100 C120 160 40 160 40 100")
        tolerance = 36 if age == 5 else 24
        return TraceSpec(
            glyph=glyph,
            stroke_path_svg=stroke,
            tolerance_px=tolerance,
            gentle_retry_cue="Trace gently along the glowing sparkle path!",
        )

    # VOICE_TURN
    return VoiceTurnSpec(
        prompt_key=f"{theme.theme_id}.{module.value}.age{age}",
        expected_cues=[theme.phonics_word, theme.phonics_letter.lower()]
        if module == ModuleId.PHONICS_ECHO
        else [theme.objects[0], "yes"],
        language_register=LanguageTag.EN_IN,
        max_turns=2 if age == 4 else 3,
        offline_touch_choices=[theme.phonics_word, theme.objects[0], "repeat_with_mama"],
    )


def _pick_animation_id(module: ModuleId, interaction: InteractionType, scene_idx: int) -> str:
    if scene_idx == 5:
        return "anim_mama_soft_wrap_wave"
    if interaction == InteractionType.TRACE:
        return "anim_trace_sparkle"
    if module == ModuleId.CAUSE_EFFECT:
        return "anim_cause_effect_motion"
    if interaction == InteractionType.VOICE_TURN:
        return "anim_mama_speaking_lipsync"
    if scene_idx % 2 == 1:
        return "anim_mama_encouraging"
    return "anim_mama_idle"


def build_540_packs(shared_assets: list[AssetRef]) -> list[DailyPackV1]:
    """Generate 180 days × 3 age bands (4, 5, 6) = 540 DailyPackV1 packs (3,240 scenes)."""
    asset_map = _index_assets(shared_assets)
    packs: list[DailyPackV1] = []

    for age in _AGE_BANDS:
        for day_index in range(1, _DAYS_PER_AGE + 1):
            week_index = (day_index - 1) // 7
            theme = THEMES[week_index]
            date_ist = (_BASE_DATE + timedelta(days=day_index - 1)).isoformat()
            pack_id = f"evergreen_v1_age{age}_d{day_index:03d}"

            start = (day_index - 1) % len(_ALL_MODULES)
            day_modules = [_ALL_MODULES[(start + i) % len(_ALL_MODULES)] for i in range(6)]

            scenes: list[PackScene] = []
            scene_verdicts: list[ParentAuditEvent] = []

            for scene_idx, module in enumerate(day_modules):
                scene_id = f"{pack_id}_s{scene_idx + 1}"
                interaction = _pick_interaction(age, module)
                count = _count_for(age, day_index, scene_idx)
                max_sec = _scene_max_sec(age, module, scene_idx)
                localized = build_localized_prompts(
                    module,
                    theme,
                    count=count,
                    scene_idx=scene_idx,
                    child_token=_CHILD_NAME_TOKEN,
                )
                prompt_template = localized[LanguageTag.EN_IN.value]
                interaction_spec = _build_interaction_spec(interaction, module, theme, age, count)

                anim_id = _pick_animation_id(module, interaction, scene_idx)
                music_id = "music_soft_wrap_lullaby" if scene_idx == 5 else "music_rhythm_pulse_bed"

                asset_ids: list[str] = [theme.sprite_id, anim_id, music_id]
                if scene_idx == 5 and "sfx_completion_stamp_chime" in asset_map:
                    asset_ids.append("sfx_completion_stamp_chime")
                media_refs = [asset_map[aid] for aid in asset_ids if aid in asset_map]

                video_cue: VideoCue | None = None
                if module in (ModuleId.CAUSE_EFFECT, ModuleId.STORY_SEQUENCE):
                    duration_sec = {4: 6, 5: 8, 6: 10}[age]
                    video_cue = VideoCue(
                        video_asset_id=f"vid_{theme.theme_id}_{module.value}_age{age}",
                        duration_sec=duration_sec,
                        autoplay=False,
                        trigger_action="tap_to_watch",
                        captions_text=f"{theme.title}: {theme.cause_effect_pair[1]}"[:300],
                    )

                scene = PackScene(
                    scene_id=scene_id,
                    module=module,
                    interaction=interaction,
                    mama_prompt=prompt_template,
                    mama_prompt_template=prompt_template,
                    localized_prompts=localized,
                    assets=asset_ids,
                    media_assets=media_refs,
                    concept_card_ids=[],
                    max_sec=max_sec,
                    wrap_safe=True,
                    interaction_spec=interaction_spec,
                    animation_cue=AnimationCue(
                        rig_asset_id=anim_id,
                        state="soft_wrap"
                        if scene_idx == 5
                        else ("speaking" if interaction == InteractionType.VOICE_TURN else "active"),
                        lip_sync=(interaction == InteractionType.VOICE_TURN or module == ModuleId.PHONICS_ECHO),
                    ),
                    music_cue=MusicCue(
                        track_asset_id=music_id,
                        loop=True,
                        duck_during_voice_db=-12.0,
                        loudness_lufs=-16.0,
                    ),
                    video_cue=video_cue,
                )
                scenes.append(scene)
                scene_verdicts.append(
                    ParentAuditEvent(
                        artifact_id=scene_id,
                        verdict=Verdict.APPROVED,
                        reasons=["evergreen_deterministic_pass", f"age_band_{age}"],
                        confidence=1.0,
                    )
                )

            packs.append(
                DailyPackV1(
                    pack_id=pack_id,
                    date_ist=date_ist,
                    day_index=day_index,
                    age_years=age,
                    source_tier=SourceTier.EVERGREEN,
                    theme_id=theme.theme_id,
                    cap_minutes=15,
                    modules_used=day_modules,
                    scenes=scenes,
                    scene_verdicts=scene_verdicts,
                    parent_agent_verdict=Verdict.APPROVED,
                )
            )

    return packs


def _sanitize_child_name(raw_name: str) -> str:
    cleaned = _CONTROL_CHARS_RE.sub("", raw_name).strip()
    return cleaned[:64] if cleaned else "friend"


def hydrate_pack_for_child(pack: DailyPackV1, child: ChildProfileV1) -> DailyPackV1:
    """Substitute {{CHILD_NAME}} in memory without mutating pack or logging PII."""
    safe_name = _sanitize_child_name(child.display_name)
    primary_lang = child.preferred_languages[0].value if child.preferred_languages else LanguageTag.EN_IN.value

    hydrated = pack.model_copy(deep=True)
    for scene in hydrated.scenes:
        updated_localized: dict[str, str] = {}
        for lang_key, template_text in scene.localized_prompts.items():
            updated_localized[lang_key] = template_text.replace(_CHILD_NAME_TOKEN, safe_name)[:500]
        scene.localized_prompts = updated_localized

        chosen_template = updated_localized.get(primary_lang) or updated_localized.get(LanguageTag.EN_IN.value)
        if chosen_template is not None:
            scene.mama_prompt = chosen_template[:500]
        elif scene.mama_prompt_template is not None:
            scene.mama_prompt = scene.mama_prompt_template.replace(_CHILD_NAME_TOKEN, safe_name)[:500]
        else:
            scene.mama_prompt = scene.mama_prompt.replace(_CHILD_NAME_TOKEN, safe_name)[:500]

        if scene.video_cue and scene.video_cue.captions_text:
            scene.video_cue.captions_text = scene.video_cue.captions_text.replace(
                _CHILD_NAME_TOKEN, safe_name
            )[:300]

    return hydrated
