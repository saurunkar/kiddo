"""Pure typed ADK `FunctionTool` definitions for Mama's curriculum & book agents.

Every tool enforces strict tenant scoping (`family_id`) and zero-PII outputs
(never returning `display_name`, raw book paragraphs, or advertising IDs).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable

from google.adk.tools import FunctionTool

from src.book_ingest.store import get_book_ingest_store
from src.contracts.models import AssetKind, ConceptCardV1, IngestionStatus, ModuleId
from src.evergreen.catalog_store import get_catalog_store
from src.storage.repository import get_storage


def build_curriculum_tools(
    *,
    session_cards: list[ConceptCardV1] | None = None,
    tool_trace_sink: list[str] | None = None,
) -> tuple[list[FunctionTool], list[FunctionTool]]:
    """Build `(analyst_tools, planner_tools)` scoped to the current planning run."""
    extra_cards = list(session_cards or [])

    def _record(name: str) -> None:
        if tool_trace_sink is not None:
            tool_trace_sink.append(name)

    def read_child_telemetry(family_id: str, child_id: str) -> dict[str, Any]:
        """Summarize recent PII-free child telemetry events into mastered/struggling modules."""
        _record("read_child_telemetry")
        storage = get_storage()
        events = storage.list_docs(
            "telemetry_events",
            filters={"family_id": family_id, "child_id": child_id},
        )
        valid_modules = {m.value for m in ModuleId}
        completions: dict[str, int] = {}
        retries: dict[str, int] = {}
        total_scenes = 0

        for ev in events[-100:]:
            meta = ev.get("metadata") or {}
            mod = str(meta.get("module") or "")
            ev_type = str(ev.get("event_type") or "")
            if mod in valid_modules:
                if ev_type in {"scene_completed", "pack_scene_done", "mastery_hit"}:
                    completions[mod] = completions.get(mod, 0) + 1
                    total_scenes += 1
                elif ev_type in {"scene_retry", "gentle_retry", "hint_triggered"}:
                    retries[mod] = retries.get(mod, 0) + 1
                if int(meta.get("retry_count") or 0) >= 2:
                    retries[mod] = retries.get(mod, 0) + int(meta.get("retry_count") or 0)

        struggling = [
            mod for mod, count in sorted(retries.items(), key=lambda kv: -kv[1]) if count >= 2
        ]
        mastered = [
            mod
            for mod, count in sorted(completions.items(), key=lambda kv: -kv[1])
            if count >= 2 and mod not in struggling
        ]
        return {
            "child_id": child_id,
            "event_count": len(events),
            "scenes_completed": total_scenes,
            "mastered_modules": mastered[:4],
            "struggling_modules": struggling[:4],
        }

    def fetch_family_concept_cards(family_id: str) -> dict[str, Any]:
        """Fetch active, non-expired, derived ConceptCardV1 motifs for a family."""
        _record("fetch_family_concept_cards")
        now = datetime.now(timezone.utc)
        store_cards = get_book_ingest_store().list_cards(family_id)
        merged: dict[str, ConceptCardV1] = {}
        for card in [*store_cards, *extra_cards]:
            if card.family_id != family_id:
                continue
            if card.status == IngestionStatus.DELETED:
                continue
            if card.expires_at and card.expires_at <= now:
                continue
            merged[card.card_id] = card

        card_ids: list[str] = []
        objects: list[str] = []
        phonics_cues: list[str] = []
        counting_motifs: list[str] = []
        for card in merged.values():
            card_ids.append(card.card_id)
            for o in card.objects:
                if o not in objects:
                    objects.append(o)
            for p in card.phonics_cues:
                if p not in phonics_cues:
                    phonics_cues.append(p)
            for m in card.counting_motifs:
                if m not in counting_motifs:
                    counting_motifs.append(m)

        return {
            "card_ids": card_ids[:8],
            "objects": objects[:12],
            "phonics_cues": phonics_cues[:8],
            "counting_motifs": counting_motifs[:8],
        }

    def query_evergreen_templates(age_years: int, day_index: int) -> dict[str, Any]:
        """Query the 540-pack Evergreen catalog for age-calibrated theme & template hints."""
        _record("query_evergreen_templates")
        safe_age = age_years if age_years in (4, 5, 6) else 5
        safe_day = max(1, min(180, day_index))
        try:
            pack = get_catalog_store().get_pack(safe_age, safe_day)
        except Exception:
            pack = None

        if pack is None:
            return {
                "found": False,
                "theme_id": "evergreen_gentle_start",
                "keywords": ["mango", "lotus", "star", "leaf"],
                "modules": [ModuleId.PHONICS_ECHO.value, ModuleId.NUMBER_GRAB.value],
            }

        keywords: list[str] = []
        for scene in pack.scenes:
            spec = scene.interaction_spec
            if hasattr(spec, "expected_cues"):
                for cue in getattr(spec, "expected_cues") or []:
                    token = str(cue).strip().split()[0].lower()
                    if 2 <= len(token) <= 16 and token.isalpha() and token not in keywords:
                        keywords.append(token)
            elif hasattr(spec, "correct_target_ids"):
                for tid in getattr(spec, "correct_target_ids") or []:
                    token = str(tid).split("_")[0].lower()
                    if 2 <= len(token) <= 16 and token.isalpha() and token not in keywords:
                        keywords.append(token)

        return {
            "found": True,
            "pack_id": pack.pack_id,
            "theme_id": pack.theme_id,
            "keywords": keywords[:6] or ["mango", "lotus", "star"],
            "modules": [m.value for m in pack.modules_used],
        }

    def select_verified_media_assets(module_id: str) -> dict[str, Any]:
        """Bind verified SHA-256 SVG/Lottie/Music assets from the Evergreen catalog."""
        _record("select_verified_media_assets")
        del module_id
        try:
            shared = get_catalog_store().list_assets()
        except Exception:
            shared = []

        visual_assets: list[dict[str, Any]] = []
        music_track_id = "track_soft_tabla_v1"
        for asset in shared:
            if asset.asset_kind in {AssetKind.LAYERED_SVG, AssetKind.LOTTIE_ANIM}:
                if len(visual_assets) < 2:
                    visual_assets.append(asset.model_dump(mode="json"))
            elif asset.asset_kind == AssetKind.MUSIC_TRACK:
                music_track_id = asset.asset_id

        return {
            "assets": visual_assets,
            "music_track_id": music_track_id,
        }

    analyst_tools = [
        FunctionTool(read_child_telemetry),
        FunctionTool(fetch_family_concept_cards),
    ]
    planner_tools = [
        FunctionTool(query_evergreen_templates),
        FunctionTool(select_verified_media_assets),
    ]
    return analyst_tools, planner_tools


def build_book_ingest_tools(
    *,
    miner_fn: Callable[[], dict[str, Any]],
    tool_trace_sink: list[str] | None = None,
) -> list[FunctionTool]:
    """Build ADK `FunctionTool` list for `BookIngestAgent`."""

    def mine_sanitized_book_concepts(job_id: str) -> dict[str, Any]:
        """Extract IP-safe candidate objects, phonics cues, and counting motifs."""
        if tool_trace_sink is not None:
            tool_trace_sink.append("mine_sanitized_book_concepts")
        result = dict(miner_fn())
        result["job_id"] = job_id
        return result

    return [FunctionTool(mine_sanitized_book_concepts)]
