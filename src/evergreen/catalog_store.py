"""Lazy, thread-safe in-memory store for the 540-pack evergreen catalog."""

from __future__ import annotations

import gzip
import threading
from pathlib import Path

from src.config import get_config
from src.contracts.models import AssetRef, DailyPackV1, EvergreenCatalogManifestV1


class EvergreenCatalogStore:
    """Lazily loads and caches manifest.json and packs_540.jsonl.gz."""

    def __init__(self, catalog_dir: Path | str | None = None) -> None:
        self._explicit_dir = Path(catalog_dir) if catalog_dir is not None else None
        self._lock = threading.Lock()
        self._manifest: EvergreenCatalogManifestV1 | None = None
        self._packs_by_key: dict[tuple[int, int], DailyPackV1] | None = None

    @property
    def catalog_dir(self) -> Path:
        if self._explicit_dir is not None:
            return self._explicit_dir
        return Path(get_config().catalog_dir)

    def _ensure_manifest(self) -> EvergreenCatalogManifestV1:
        if self._manifest is not None:
            return self._manifest
        with self._lock:
            if self._manifest is None:
                manifest_path = self.catalog_dir / "manifest.json"
                raw = manifest_path.read_text(encoding="utf-8")
                self._manifest = EvergreenCatalogManifestV1.model_validate_json(raw)
        return self._manifest

    def _ensure_packs(self) -> dict[tuple[int, int], DailyPackV1]:
        if self._packs_by_key is not None:
            return self._packs_by_key
        with self._lock:
            if self._packs_by_key is None:
                packs_path = self.catalog_dir / "packs_540.jsonl.gz"
                indexed: dict[tuple[int, int], DailyPackV1] = {}
                with gzip.open(packs_path, "rt", encoding="utf-8") as fh:
                    for line in fh:
                        stripped = line.strip()
                        if not stripped:
                            continue
                        pack = DailyPackV1.model_validate_json(stripped)
                        if pack.age_years is not None and pack.day_index is not None:
                            indexed[(int(pack.age_years), int(pack.day_index))] = pack
                self._packs_by_key = indexed
        return self._packs_by_key

    def get_manifest(self) -> EvergreenCatalogManifestV1:
        return self._ensure_manifest()

    def get_pack(self, age_years: int, day_index: int) -> DailyPackV1 | None:
        return self._ensure_packs().get((age_years, day_index))

    def list_assets(self) -> list[AssetRef]:
        return list(self._ensure_manifest().shared_assets)

    def get_pack_count(self) -> int:
        return len(self._ensure_packs())


_default_store = EvergreenCatalogStore()


def get_catalog_store() -> EvergreenCatalogStore:
    """Return the process-wide default lazy evergreen catalog store."""
    return _default_store
