"""Build the 540-pack evergreen catalog and local multimodal asset bundle."""

from __future__ import annotations

import gzip
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.contracts.models import (
    AssetKind,
    EvergreenCatalogManifestV1,
    EvergreenPackEntry,
    LanguageTag,
)
from src.evergreen.factory import build_540_packs
from src.evergreen.media_studio import generate_local_media_bundle
from src.evergreen.themes import THEMES

CATALOG_VERSION = "evergreen_v1.0.0"


def build_catalog(output_dir: Path | None = None) -> EvergreenCatalogManifestV1:
    target_dir = output_dir or (PROJECT_ROOT / "catalog" / "evergreen_v1")
    target_dir.mkdir(parents=True, exist_ok=True)

    shared_assets = generate_local_media_bundle(target_dir)
    packs = build_540_packs(shared_assets)

    entries: list[EvergreenPackEntry] = []
    packs_gz_path = target_dir / "packs_540.jsonl.gz"
    uncompressed_bytes = 0
    scene_count = 0

    with open(packs_gz_path, "wb") as raw_fh:
        with gzip.GzipFile(filename="packs_540.jsonl", mode="wb", fileobj=raw_fh, mtime=0) as gz_fh:
            for pack in packs:
                assert pack.age_years is not None and pack.day_index is not None and pack.theme_id is not None
                line_bytes = (pack.model_dump_json() + "\n").encode("utf-8")
                uncompressed_bytes += len(line_bytes)
                scene_count += len(pack.scenes)
                gz_fh.write(line_bytes)
                entries.append(
                    EvergreenPackEntry(
                        pack_id=pack.pack_id,
                        age_years=pack.age_years,
                        day_index=pack.day_index,
                        theme_id=pack.theme_id,
                        sha256=hashlib.sha256(line_bytes).hexdigest(),
                        byte_size=len(line_bytes),
                    )
                )

    modalities_included = sorted(
        {asset.asset_kind for asset in shared_assets},
        key=lambda kind: kind.value,
    )
    if AssetKind.MICRO_VIDEO not in modalities_included:
        # Video cues are declared as non-autoplay references; include only actual generated asset kinds
        pass

    manifest = EvergreenCatalogManifestV1(
        catalog_version=CATALOG_VERSION,
        generated_at=datetime(2026, 1, 1, 0, 0, 0, tzinfo=timezone.utc),
        pack_count=len(packs),
        scene_count=scene_count,
        supported_languages=list(LanguageTag),
        modalities_included=modalities_included,
        entries=entries,
        shared_assets=shared_assets,
    )

    manifest_path = target_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest.model_dump(mode="json"), indent=2) + "\n",
        encoding="utf-8",
    )

    compressed_bytes = packs_gz_path.stat().st_size
    asset_bytes = sum(a.byte_size for a in shared_assets)
    total_bundle_bytes = compressed_bytes + asset_bytes + manifest_path.stat().st_size

    print(f"Catalog version : {manifest.catalog_version}")
    print(f"Output dir      : {target_dir}")
    print(f"Themes          : {len(THEMES)}")
    print(f"Packs           : {manifest.pack_count}")
    print(f"Scenes          : {manifest.scene_count}")
    print(f"Languages       : {len(manifest.supported_languages)}")
    print(f"Shared assets   : {len(shared_assets)} ({asset_bytes / 1024:.1f} KB)")
    print(f"Packs JSONL     : {uncompressed_bytes / 1024:.1f} KB raw -> {compressed_bytes / 1024:.1f} KB gzip")
    print(f"Manifest JSON   : {manifest_path.stat().st_size / 1024:.1f} KB")
    print(f"Total bundle    : {total_bundle_bytes / 1024:.1f} KB ({total_bundle_bytes / (1024 * 1024):.2f} MB)")
    return manifest


def main() -> int:
    build_catalog()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
