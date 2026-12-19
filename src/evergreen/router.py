"""FastAPI router exposing read-only evergreen catalog manifest, packs, and assets."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Path

from src.contracts.models import AssetRef, DailyPackV1, EvergreenCatalogManifestV1
from src.evergreen.catalog_store import EvergreenCatalogStore, get_catalog_store

router = APIRouter(prefix="/v1/evergreen", tags=["evergreen"])


@router.get("/manifest", response_model=EvergreenCatalogManifestV1)
async def get_evergreen_manifest(
    store: EvergreenCatalogStore = Depends(get_catalog_store),
) -> EvergreenCatalogManifestV1:
    """Return the integrity manifest for the 540-pack evergreen catalog."""
    return store.get_manifest()


@router.get("/packs/{age_years}/{day_index}", response_model=DailyPackV1)
async def get_evergreen_pack(
    age_years: int = Path(ge=4, le=6, description="Child age band (4, 5, or 6)."),
    day_index: int = Path(ge=1, le=180, description="Curriculum day index (1..180)."),
    store: EvergreenCatalogStore = Depends(get_catalog_store),
) -> DailyPackV1:
    """Return a single template DailyPackV1 for the given age band and day index."""
    pack = store.get_pack(age_years, day_index)
    if pack is None:
        raise HTTPException(
            status_code=404,
            detail=f"Evergreen pack not found for age_years={age_years}, day_index={day_index}",
        )
    return pack


@router.get("/assets", response_model=list[AssetRef])
async def list_evergreen_assets(
    store: EvergreenCatalogStore = Depends(get_catalog_store),
) -> list[AssetRef]:
    """Return metadata descriptors for all locally bundled shared evergreen assets."""
    return store.list_assets()
