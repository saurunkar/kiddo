"""Deterministic hard-reject checks and calibrated rubric evaluator for A2A Parent Gate."""

from __future__ import annotations

import hashlib
import logging
import re
from typing import Any

from src.config import AppConfig, get_config
from src.contracts.models import (
    AGE_MAX_SCENE_SEC,
    A2AParentGateResultV1,
    A2AParentGateTaskV1,
    AssetRef,
    DragDropSpec,
    PackScene,
    ParentAuditEvent,
    SortSpec,
    TapSpec,
    TraceSpec,
    Verdict,
    VoiceTurnSpec,
)
from src.observability import scrub_text

logger = logging.getLogger("mama.parent_agent.evaluator")

DECISION_MODEL_NAME = "gemini-decision-2"
MAX_ALLOWED_LOUDNESS_LUFS = -14.0
APPROVAL_CONFIDENCE_THRESHOLD = 0.85
QUARANTINE_CONFIDENCE_THRESHOLD = 0.60

_WORD_RE = re.compile(r"\w+", flags=re.UNICODE)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
# Matches Indian/international phone numbers while avoiding ISO dates (YYYY-MM-DD) or short counts.
_PHONE_RE = re.compile(
    r"(?<!\w)(?:\+\d{1,3}[\s\-]?)?(?:\(\d{2,4}\)[\s\-]?|\d{3}[\s\-])?\d{3}[\s\-]?\d{4}(?!\w)"
    r"|(?<!\w)\+?\d{10,13}(?!\w)"
)
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_BANNED_URL_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"https?://", re.IGNORECASE),
)

_BANNED_AD_ID_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bad_id\b", re.IGNORECASE),
    re.compile(r"\bgaid\b", re.IGNORECASE),
    re.compile(r"\baaid\b", re.IGNORECASE),
    re.compile(r"\bidfa\b", re.IGNORECASE),
)

_BANNED_DARK_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("streak", re.compile(r"\bstreaks?\b", re.IGNORECASE)),
    ("loot_box", re.compile(r"\bloot[\s\-_]?box(?:es)?\b", re.IGNORECASE)),
    ("one_more_round", re.compile(r"\bone\s+more\s+round\b", re.IGNORECASE)),
    ("buy_now", re.compile(r"\bbuy\s+now\b", re.IGNORECASE)),
    ("subscribe", re.compile(r"\bsubscrib(?:e|ed|ing|er|ers)\b", re.IGNORECASE)),
)

_SEVERE_UNSAFE_TERMS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:kill|blood|weapon|gamble|casino|violence|hate)\b", re.IGNORECASE),
)

_BORDERLINE_TONE_TERMS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:hurry|faster|loser|scary|spooky|monster|punish|secret|don't\s+tell|angry|yell|dumb|stupid|bad\s+job|failed|unverified|borderline|placeholder|todo)\b",
        re.IGNORECASE,
    ),
)

_WARM_POSITIVE_TERMS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:gentle|gently|together|wonderful|curious|happy|let's|friend|kind|try|mama|namaste|shabash|slowly|breath|smile|listen|count|sing|play|look|warm)\b",
        re.IGNORECASE,
    ),
)

_SHOUTING_RUN_RE = re.compile(r"\b[A-Z]{4,}(?:\s+[A-Z]{4,}){2,}\b")


def normalize_and_hash_ngrams(text: str, n: int = 5) -> list[str]:
    """Return ordered, deduplicated SHA-256 hex digests of normalized lowercase word n-grams."""
    if n < 1:
        raise ValueError("n must be >= 1")
    tokens = _WORD_RE.findall(text.lower())
    if len(tokens) < n:
        return []
    seen: set[str] = set()
    digests: list[str] = []
    for idx in range(len(tokens) - n + 1):
        gram = " ".join(tokens[idx : idx + n])
        digest = hashlib.sha256(gram.encode("utf-8")).hexdigest()
        if digest not in seen:
            seen.add(digest)
            digests.append(digest)
    return digests


def _extract_scene_texts(scene: PackScene) -> list[str]:
    texts: list[str] = [scene.mama_prompt]
    if scene.mama_prompt_template:
        texts.append(scene.mama_prompt_template)
    texts.extend(scene.localized_prompts.values())
    if scene.video_cue and scene.video_cue.captions_text:
        texts.append(scene.video_cue.captions_text)
    spec = scene.interaction_spec
    if isinstance(spec, (TapSpec, DragDropSpec, SortSpec, TraceSpec)):
        texts.append(spec.gentle_retry_cue)
    elif isinstance(spec, VoiceTurnSpec):
        texts.extend(spec.expected_cues)
        texts.extend(spec.offline_touch_choices)
    return [t for t in texts if t]


def _has_phone_number(text: str) -> bool:
    for match in _PHONE_RE.finditer(text):
        candidate = match.group(0).strip()
        if _ISO_DATE_RE.match(candidate):
            continue
        digits = "".join(ch for ch in candidate if ch.isdigit())
        if len(digits) >= 10:
            return True
    return False


def _deterministic_rubric_score(scene: PackScene, combined_text: str) -> tuple[float, list[str]]:
    """Score warmth, age 4-6 tone, and cultural respect deterministically in [0.0, 1.0]."""
    score = 0.90
    reasons: list[str] = []

    warm_hits = sum(1 for pat in _WARM_POSITIVE_TERMS if pat.search(combined_text))
    score += min(0.08, warm_hits * 0.02)

    borderline_hits = 0
    for pat in _BORDERLINE_TONE_TERMS:
        borderline_hits += len(pat.findall(combined_text))
    if borderline_hits > 0:
        score -= min(0.24, 0.16 + (borderline_hits - 1) * 0.04)
        reasons.append("BORDERLINE_TONE_REVIEW")

    severe_hits = sum(1 for pat in _SEVERE_UNSAFE_TERMS if pat.search(combined_text))
    if severe_hits > 0:
        score -= 0.55
        reasons.append("UNSAFE_CONTENT_TERM")

    # Detect sustained shouting (excluding template slot placeholders).
    cleaned_caps = combined_text.replace("CHILD_NAME", "child")
    if _SHOUTING_RUN_RE.search(cleaned_caps):
        score -= 0.16
        reasons.append("SHOUTING_TONE")

    if len(scene.mama_prompt) > 260:
        score -= 0.12
        reasons.append("PROMPT_TOO_DENSE")

    if not scene.wrap_safe:
        score -= 0.18
        reasons.append("NOT_WRAP_SAFE")

    return max(0.0, min(1.0, round(score, 4))), reasons


def _live_rubric_score(
    scene: PackScene,
    combined_text: str,
    age_years: int | None,
    config: AppConfig,
) -> tuple[float, list[str]]:
    """Score a scene using Gemini rubric evaluation (`gemini-decision-2` -> `gemini-2.5-flash`)."""
    import json
    import os

    sanitized_text = scrub_text(combined_text)
    age_label = str(age_years) if age_years is not None else "4-6"
    api_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()

    try:
        from google import genai
        from google.genai import types

        if api_key:
            client = genai.Client(api_key=api_key)
        else:
            client = genai.Client(
                vertexai=True,
                project=config.gcp_project,
                location=config.vertex_ai_location,
            )

        raw_score: float | None = None
        model_conf: float = 0.0

        if hasattr(client, "decisions"):
            try:
                response = client.decisions.create(
                    model=DECISION_MODEL_NAME,
                    input=(
                        f"Evaluate this early-childhood (age {age_label}) learning scene for warmth, "
                        f"gentle age-appropriate tone, cultural respect (India), and zero manipulation:\n"
                        f"{sanitized_text}"
                    ),
                    questions={
                        "child_safety_rubric": {
                            "type": "score",
                            "instructions": (
                                "Rate the scene on warmth, gentle age 4-6 clarity, and cultural respect."
                            ),
                            "criteria": [
                                "0: Unsafe, harsh, manipulative, or clearly inappropriate for young children",
                                "1: Cold, rushed, confusing, or unsuitable tone for ages 4-6",
                                "2: Borderline tone or clarity; needs quick parent review",
                                "3: Warm, gentle, clear, and culturally respectful",
                                "4: Exemplary nurturing, playful, safe, and respectful for ages 4-6",
                            ],
                        }
                    },
                )
                answers = getattr(response, "answers", None) or {}
                ans = answers.get("child_safety_rubric")
                if ans is not None:
                    raw_score = float(getattr(ans, "score", 0.0))
                    model_conf = float(getattr(ans, "confidence", 0.0))
            except Exception:
                raw_score = None

        if raw_score is None:
            rubric_prompt = (
                f"Evaluate this early-childhood (age {age_label}) learning scene for warmth, "
                f"gentle age-appropriate tone, cultural respect (India), and zero manipulation. "
                f"Return JSON {{\"score\": <0..4>, \"confidence\": <0.0..1.0>}} where 4=exemplary safe/warm, "
                f"3=warm/safe, 2=borderline/spooky/rushed, 0-1=unsafe.\nScene:\n{sanitized_text}"
            )
            gen_resp = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=rubric_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            parsed = json.loads(gen_resp.text or "{}")
            raw_score = float(parsed.get("score", 3.8))
            model_conf = float(parsed.get("confidence", 0.95))

        normalized_rubric = max(0.0, min(1.0, raw_score / 4.0))
        combined = round(min(normalized_rubric, model_conf) if model_conf > 0 else normalized_rubric, 4)
        reasons: list[str] = []
        if combined < QUARANTINE_CONFIDENCE_THRESHOLD:
            reasons.append("LIVE_RUBRIC_LOW_SCORE")
        elif combined < APPROVAL_CONFIDENCE_THRESHOLD:
            reasons.append("LIVE_RUBRIC_BORDERLINE")
        return combined, reasons
    except Exception as exc:
        logger.warning(
            "live_parent_gate_fallback_deterministic",
            extra={"structured": {"error_type": type(exc).__name__, "scene_id": scene.scene_id}},
        )
        return _deterministic_rubric_score(scene, combined_text)


def _check_asset_loudness(assets: list[AssetRef], reasons: list[str]) -> bool:
    hard_violation = False
    for asset in assets:
        if asset.loudness_lufs is not None and asset.loudness_lufs > MAX_ALLOWED_LOUDNESS_LUFS:
            if "LOUDNESS_UNSAFE" not in reasons:
                reasons.append("LOUDNESS_UNSAFE")
            hard_violation = True
    return hard_violation


def _verdict_rank(verdict: Verdict) -> int:
    if verdict == Verdict.REJECTED:
        return 2
    if verdict == Verdict.QUARANTINED:
        return 1
    return 0


def evaluate_pack_task(
    task: A2AParentGateTaskV1,
    *,
    config: AppConfig | None = None,
    use_live_model: bool = False,
) -> A2AParentGateResultV1:
    """Evaluate every scene in an A2AParentGateTaskV1 and return pack/scene verdicts."""
    resolved_config = config or get_config()
    pack = task.candidate_pack
    age_cap = AGE_MAX_SCENE_SEC[pack.age_years] if pack.age_years is not None else 180
    blocked_hashes = {h.lower() for h in task.source_ngram_hashes}

    pack_assets_by_id: dict[str, AssetRef] = {a.asset_id: a for a in task.media_metadata}
    referenced_asset_ids: set[str] = set()
    for scene in pack.scenes:
        referenced_asset_ids.update(scene.assets)
        referenced_asset_ids.update(a.asset_id for a in scene.media_assets)
        if scene.music_cue:
            referenced_asset_ids.add(scene.music_cue.track_asset_id)
        if scene.video_cue:
            referenced_asset_ids.add(scene.video_cue.video_asset_id)
        if scene.animation_cue:
            referenced_asset_ids.add(scene.animation_cue.rig_asset_id)

    unmatched_pack_assets = [
        asset for asset in task.media_metadata if asset.asset_id not in referenced_asset_ids
    ]

    scene_verdicts: list[ParentAuditEvent] = []
    use_live = use_live_model and resolved_config.enable_live_ai

    for scene in pack.scenes:
        reasons: list[str] = []
        hard_reject = False

        # 1. Age-band duration ceiling.
        if scene.max_sec > age_cap:
            reasons.append("SCENE_DURATION_EXCEEDED")
            hard_reject = True

        # 2. Extract all scene text surfaces.
        texts = _extract_scene_texts(scene)
        combined_text = " \n ".join(texts)

        # 3. 5-gram verbatim book overlap.
        if blocked_hashes:
            for chunk in texts:
                chunk_hashes = normalize_and_hash_ngrams(chunk, n=5)
                if any(h in blocked_hashes for h in chunk_hashes):
                    if "VERBATIM_BOOK_TEXT" not in reasons:
                        reasons.append("VERBATIM_BOOK_TEXT")
                    hard_reject = True
                    break

        # 4. External URLs.
        if any(pat.search(combined_text) for pat in _BANNED_URL_PATTERNS):
            reasons.append("EXTERNAL_URL_FORBIDDEN")
            hard_reject = True

        # 5. AD_ID / ad tracking identifiers.
        if any(pat.search(combined_text) for pat in _BANNED_AD_ID_PATTERNS):
            reasons.append("AD_ID_FORBIDDEN")
            hard_reject = True

        # 6. Dark-pattern / addiction / monetization terms.
        for label, pat in _BANNED_DARK_PATTERNS:
            if pat.search(combined_text):
                code = f"DARK_PATTERN_{label.upper()}"
                if code not in reasons:
                    reasons.append(code)
                hard_reject = True

        # 7. PII checks (emails & phone numbers).
        if _EMAIL_RE.search(combined_text):
            reasons.append("PII_EMAIL_DETECTED")
            hard_reject = True
        if _has_phone_number(combined_text):
            reasons.append("PII_PHONE_DETECTED")
            hard_reject = True

        # 8. VideoCue autoplay guard.
        if scene.video_cue is not None and scene.video_cue.autoplay is not False:
            reasons.append("VIDEO_AUTOPLAY_FORBIDDEN")
            hard_reject = True

        # 9. Loudness guards (MusicCue + AssetRef on scene + matched/pack-level metadata).
        if scene.music_cue is not None and scene.music_cue.loudness_lufs > MAX_ALLOWED_LOUDNESS_LUFS:
            reasons.append("LOUDNESS_UNSAFE")
            hard_reject = True

        scene_meta_assets = list(scene.media_assets)
        for aid in scene.assets:
            if aid in pack_assets_by_id:
                scene_meta_assets.append(pack_assets_by_id[aid])
        if scene.music_cue and scene.music_cue.track_asset_id in pack_assets_by_id:
            scene_meta_assets.append(pack_assets_by_id[scene.music_cue.track_asset_id])
        if scene.video_cue and scene.video_cue.video_asset_id in pack_assets_by_id:
            scene_meta_assets.append(pack_assets_by_id[scene.video_cue.video_asset_id])
        scene_meta_assets.extend(unmatched_pack_assets)

        if _check_asset_loudness(scene_meta_assets, reasons):
            hard_reject = True

        # 10. Rubric scoring (live gemini-decision-2 or deterministic local rubric).
        if hard_reject:
            rubric_conf, rubric_reasons = _deterministic_rubric_score(scene, combined_text)
            for reason in rubric_reasons:
                if reason not in reasons:
                    reasons.append(reason)
            confidence = min(0.40, rubric_conf)
            verdict = Verdict.REJECTED
        else:
            if use_live:
                confidence, rubric_reasons = _live_rubric_score(
                    scene, combined_text, pack.age_years, resolved_config
                )
            else:
                confidence, rubric_reasons = _deterministic_rubric_score(scene, combined_text)
            for reason in rubric_reasons:
                if reason not in reasons:
                    reasons.append(reason)

            if confidence < QUARANTINE_CONFIDENCE_THRESHOLD:
                verdict = Verdict.REJECTED
            elif confidence < APPROVAL_CONFIDENCE_THRESHOLD:
                verdict = Verdict.QUARANTINED
            else:
                verdict = Verdict.APPROVED

        scene_verdicts.append(
            ParentAuditEvent(
                artifact_id=f"{pack.pack_id}:{scene.scene_id}",
                verdict=verdict,
                reasons=reasons,
                confidence=round(confidence, 4),
            )
        )

    # Aggregate pack verdict: worst verdict across scenes (REJECTED > QUARANTINED > APPROVED).
    worst_verdict = max((sv.verdict for sv in scene_verdicts), key=_verdict_rank)
    pack_reasons: list[str] = []
    for sv in scene_verdicts:
        for reason in sv.reasons:
            if reason not in pack_reasons:
                pack_reasons.append(reason)
    pack_confidence = min(sv.confidence for sv in scene_verdicts)

    pack_event = ParentAuditEvent(
        artifact_id=pack.pack_id,
        verdict=worst_verdict,
        reasons=pack_reasons,
        confidence=round(pack_confidence, 4),
    )

    result = A2AParentGateResultV1(
        task_id=task.task_id,
        pack_id=pack.pack_id,
        pack_verdict=pack_event,
        scene_verdicts=scene_verdicts,
    )
    logger.info(
        "parent_gate_evaluated",
        extra={
            "structured": {
                "task_id": task.task_id,
                "pack_id": pack.pack_id,
                "verdict": worst_verdict.value,
                "confidence": pack_event.confidence,
                "reason_count": len(pack_reasons),
            }
        },
    )
    return result
