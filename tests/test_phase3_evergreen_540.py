"""Phase 3 tests verifying the 540-pack evergreen catalog, local assets, hydration, and router."""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import struct
import wave
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from scripts.sync_evergreen_to_gcs import sync_evergreen
from src.contracts.models import (
    AGE_MAX_SCENE_SEC,
    AssetKind,
    ChildProfileV1,
    DailyPackV1,
    EvergreenCatalogManifestV1,
    LanguageTag,
    ModuleId,
    Verdict,
)
from src.evergreen.catalog_store import EvergreenCatalogStore
from src.evergreen.factory import hydrate_pack_for_child
from src.evergreen.media_studio import generate_micro_video_cloud, generate_music_cloud
from src.evergreen.router import router as evergreen_router
from src.evergreen.catalog_store import get_catalog_store
from src.evergreen.themes import THEMES

CATALOG_DIR = Path(__file__).resolve().parent.parent / "catalog" / "evergreen_v1"
REQUIRED_LOTTIE_KEYS = frozenset({"v", "fr", "ip", "op", "w", "h", "nm", "ddd", "assets", "layers"})
ALL_LANG_VALUES = frozenset(lang.value for lang in LanguageTag)


def _load_manifest() -> EvergreenCatalogManifestV1:
    manifest_path = CATALOG_DIR / "manifest.json"
    assert manifest_path.is_file(), f"Missing manifest at {manifest_path}"
    return EvergreenCatalogManifestV1.model_validate_json(manifest_path.read_text(encoding="utf-8"))


def _load_all_packs() -> list[DailyPackV1]:
    packs_path = CATALOG_DIR / "packs_540.jsonl.gz"
    assert packs_path.is_file(), f"Missing packs bundle at {packs_path}"
    packs: list[DailyPackV1] = []
    with gzip.open(packs_path, "rt", encoding="utf-8") as fh:
        for line in fh:
            stripped = line.strip()
            if stripped:
                packs.append(DailyPackV1.model_validate_json(stripped))
    return packs


def test_manifest_and_counts() -> None:
    manifest = _load_manifest()
    assert manifest.pack_count == 540
    assert manifest.scene_count == 3240
    assert len(manifest.entries) == 540
    assert set(manifest.supported_languages) == set(LanguageTag)
    assert AssetKind.LAYERED_SVG in manifest.modalities_included
    assert AssetKind.LOTTIE_ANIM in manifest.modalities_included
    assert AssetKind.MUSIC_TRACK in manifest.modalities_included
    assert AssetKind.SFX in manifest.modalities_included


def test_540_packs_coverage_and_invariants() -> None:
    manifest = _load_manifest()
    packs = _load_all_packs()
    assert len(packs) == 540

    seen_days_by_age: dict[int, set[int]] = {4: set(), 5: set(), 6: set()}
    seen_modules: set[ModuleId] = set()
    seen_themes: set[str] = set()
    total_scenes = 0
    video_cue_count = 0
    manifest_sha_by_id = {e.pack_id: e.sha256 for e in manifest.entries}

    with gzip.open(CATALOG_DIR / "packs_540.jsonl.gz", "rb") as fh:
        raw_lines = [line for line in fh if line.strip()]
    assert len(raw_lines) == 540
    for raw_line, pack in zip(raw_lines, packs, strict=True):
        assert hashlib.sha256(raw_line).hexdigest() == manifest_sha_by_id[pack.pack_id]

    for pack in packs:
        assert pack.age_years in (4, 5, 6)
        assert pack.day_index is not None
        assert 1 <= pack.day_index <= 180
        assert pack.theme_id is not None
        assert pack.parent_agent_verdict == Verdict.APPROVED
        assert len(pack.scenes) == 6
        assert len(pack.scene_verdicts) == 6
        assert all(v.verdict == Verdict.APPROVED for v in pack.scene_verdicts)

        seen_days_by_age[pack.age_years].add(pack.day_index)
        seen_themes.add(pack.theme_id)
        seen_modules.update(pack.modules_used)

        age_cap = AGE_MAX_SCENE_SEC[pack.age_years]
        for s_idx, scene in enumerate(pack.scenes):
            total_scenes += 1
            assert scene.max_sec <= age_cap
            assert scene.wrap_safe is True
            assert scene.mama_prompt_template is not None
            assert set(scene.localized_prompts.keys()) == ALL_LANG_VALUES
            if s_idx == 0:
                assert "{{CHILD_NAME}}" in scene.mama_prompt_template
                assert all("{{CHILD_NAME}}" in txt for txt in scene.localized_prompts.values())
            else:
                assert "{{CHILD_NAME}}" not in scene.mama_prompt_template
                assert all("{{CHILD_NAME}}" not in txt for txt in scene.localized_prompts.values())
            assert scene.interaction_spec is not None
            assert scene.interaction_spec.kind == scene.interaction.value
            assert scene.animation_cue is not None
            assert scene.music_cue is not None
            assert scene.music_cue.loudness_lufs <= -14.0
            if scene.video_cue is not None:
                video_cue_count += 1
                assert scene.video_cue.autoplay is False
                assert 3 <= scene.video_cue.duration_sec <= 15

    assert total_scenes == 3240
    assert video_cue_count > 0
    for age in (4, 5, 6):
        assert seen_days_by_age[age] == set(range(1, 181))
    assert seen_modules == set(ModuleId)
    assert seen_themes == {theme.theme_id for theme in THEMES}


def test_shared_assets_exist_with_valid_hashes_and_headers() -> None:
    manifest = _load_manifest()
    assert len(manifest.shared_assets) == 19  # 10 SVGs + 6 Lotties + 3 WAVs

    for asset in manifest.shared_assets:
        assert asset.local_bundle_path is not None
        path = CATALOG_DIR / asset.local_bundle_path
        assert path.is_file(), f"Missing asset file: {path}"
        data = path.read_bytes()
        assert len(data) == asset.byte_size
        assert hashlib.sha256(data).hexdigest() == asset.sha256

        if asset.asset_kind == AssetKind.LAYERED_SVG:
            text = data.decode("utf-8")
            assert "<svg" in text
            assert '<g id="layer-' in text
            root = ET.fromstring(text)
            assert root.tag.endswith("svg")
        elif asset.asset_kind == AssetKind.LOTTIE_ANIM:
            parsed = json.loads(data.decode("utf-8"))
            assert REQUIRED_LOTTIE_KEYS.issubset(parsed.keys())
            assert isinstance(parsed["layers"], list) and len(parsed["layers"]) >= 1
        elif asset.asset_kind in (AssetKind.MUSIC_TRACK, AssetKind.SFX):
            assert asset.loudness_lufs is not None and asset.loudness_lufs <= -14.0
            with wave.open(str(path), "rb") as wav:
                assert wav.getnchannels() == 1
                assert wav.getsampwidth() == 2
                n_frames = wav.getnframes()
                assert n_frames > 0
                raw_pcm = wav.readframes(n_frames)
                samples = struct.unpack(f"<{n_frames}h", raw_pcm)
                rms = math.sqrt(sum((s / 32768.0) ** 2 for s in samples) / n_frames)
                dbfs = 20.0 * math.log10(max(rms, 1e-9))
                assert dbfs <= -16.0, f"Audio {asset.asset_id} too loud: {dbfs:.2f} dBFS"


def test_hydrate_pack_for_child_non_mutating() -> None:
    store = EvergreenCatalogStore(CATALOG_DIR)
    original = store.get_pack(5, 1)
    assert original is not None
    snapshot_before = original.model_dump_json()

    child = ChildProfileV1(
        child_id="child_test_1",
        family_id="fam_test_1",
        display_name="Aarav",
        age_years=5,
        preferred_languages=[LanguageTag.HINGLISH],
    )
    hydrated = hydrate_pack_for_child(original, child)

    # Original template pack must remain completely unmutated
    assert original.model_dump_json() == snapshot_before
    assert "{{CHILD_NAME}}" in original.scenes[0].mama_prompt
    for scene in original.scenes:
        assert "Aarav" not in scene.mama_prompt

    # Hydrated pack substitutes child name in Scene 1 greeting while keeping Scenes 2..6 un-nagging
    assert "Aarav" in hydrated.scenes[0].mama_prompt
    assert hydrated.scenes[0].mama_prompt.startswith("Hey Aarav!")
    assert all("Aarav" in txt for txt in hydrated.scenes[0].localized_prompts.values())
    for scene in hydrated.scenes:
        assert "{{CHILD_NAME}}" not in scene.mama_prompt
        assert all("{{CHILD_NAME}}" not in txt for txt in scene.localized_prompts.values())


def test_evergreen_router_endpoints() -> None:
    store = EvergreenCatalogStore(CATALOG_DIR)
    test_app = FastAPI()
    test_app.include_router(evergreen_router)
    test_app.dependency_overrides[get_catalog_store] = lambda: store

    client = TestClient(test_app)

    r_manifest = client.get("/v1/evergreen/manifest")
    assert r_manifest.status_code == 200
    assert r_manifest.json()["pack_count"] == 540

    r_pack = client.get("/v1/evergreen/packs/4/180")
    assert r_pack.status_code == 200
    body = r_pack.json()
    assert body["pack_id"] == "evergreen_v1_age4_d180"
    assert body["theme_id"] == THEMES[25].theme_id

    r_bad_age = client.get("/v1/evergreen/packs/7/1")
    assert r_bad_age.status_code == 422

    r_bad_day = client.get("/v1/evergreen/packs/5/181")
    assert r_bad_day.status_code == 422

    r_assets = client.get("/v1/evergreen/assets")
    assert r_assets.status_code == 200
    assert len(r_assets.json()) == 19


def test_sync_script_dry_run_and_cloud_studio_guards() -> None:
    plan = sync_evergreen(
        bucket_name="mama-assets-dryrun",
        catalog_dir=CATALOG_DIR,
        prefix="evergreen",
        dry_run=True,
    )
    # 19 assets + manifest.json + packs_540.jsonl.gz = 21 files
    assert len(plan) == 21
    assert any(item["object_name"] == "evergreen/manifest.json" for item in plan)
    assert any(item["object_name"] == "evergreen/packs_540.jsonl.gz" for item in plan)

    with pytest.raises(ValueError, match="lyria-realtime-exp"):
        generate_music_cloud("soft flute", model="lyria-realtime-exp")

    with pytest.raises(ValueError, match="duration_sec"):
        generate_micro_video_cloud("paper boat floating", duration_sec=20)
