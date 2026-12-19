"""Internal FastAPI worker router for triggering bounded daily pack planning."""

from __future__ import annotations

from typing import Callable

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from src.config import get_config
from src.contracts.models import (
    A2AParentGateResultV1,
    ChildProfileV1,
    ConceptCardV1,
    DailyPackV1,
    DateIstStr,
)
from src.pack_planner.planner import plan_daily_pack

router = APIRouter(tags=["pack-planner"])

OidcVerifier = Callable[[str], bool]
_custom_oidc_verifier: OidcVerifier | None = None


def set_oidc_verifier(verifier: OidcVerifier | None) -> None:
    """Inject a verifier for internal Cloud Run OIDC bearer tokens."""
    global _custom_oidc_verifier
    _custom_oidc_verifier = verifier


def _verify_internal_oidc(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> None:
    config = get_config()
    if not config.require_internal_oidc:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing internal OIDC bearer token",
        )
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty internal OIDC bearer token",
        )
    if _custom_oidc_verifier is not None and not _custom_oidc_verifier(token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid internal OIDC bearer token",
        )


class PlanPackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    child: ChildProfileV1
    concept_cards: list[ConceptCardV1] = Field(default_factory=list)
    date_ist: DateIstStr
    max_retries: int = Field(default=2, ge=0, le=5)
    use_live_model: bool = False


class PlanPackResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pack: DailyPackV1
    gate_result: A2AParentGateResultV1
    used_fallback: bool


@router.post("/internal/worker/plan-pack", response_model=PlanPackResponse)
async def plan_pack_worker(
    body: PlanPackRequest,
    _: None = Depends(_verify_internal_oidc),
) -> PlanPackResponse:
    """Internal worker endpoint invoking plan_daily_pack."""
    config = get_config()
    pack, gate_result, used_fallback = plan_daily_pack(
        child=body.child,
        concept_cards=body.concept_cards,
        date_ist=body.date_ist,
        use_live_model=body.use_live_model and config.enable_live_ai,
        max_retries=body.max_retries,
        config=config,
    )
    if not used_fallback:
        try:
            from src.storage.repository import get_storage

            day_idx = ((body.child.curriculum_day_index - 1) % 180) + 1
            doc_key = f"{body.child.family_id}:{body.child.child_id}:d{day_idx:03d}"
            get_storage().put_doc(
                "daily_packs",
                doc_key,
                {
                    "family_id": body.child.family_id,
                    "child_id": body.child.child_id,
                    "day_index": day_idx,
                    "date_ist": body.date_ist,
                    "pack": pack.model_dump(mode="json"),
                },
            )
        except Exception:
            pass
    return PlanPackResponse(
        pack=pack,
        gate_result=gate_result,
        used_fallback=used_fallback,
    )
