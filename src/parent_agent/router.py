"""FastAPI router for A2A Parent Gate evaluation and 1-tap quarantine review."""

from __future__ import annotations

from typing import Callable

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict

from src.config import get_config
from src.contracts.models import A2AParentGateResultV1, A2AParentGateTaskV1, Verdict
from src.parent_agent.evaluator import evaluate_pack_task
from src.parent_agent.store import QuarantineItem, QuarantineStatus, get_quarantine_store

router = APIRouter(tags=["parent-agent"])

FamilyIdResolver = Callable[[Request], str]
OidcVerifier = Callable[[str], bool]

_custom_family_id_resolver: FamilyIdResolver | None = None
_custom_oidc_verifier: OidcVerifier | None = None


def set_family_id_resolver(resolver: FamilyIdResolver | None) -> None:
    """Inject a resolver (e.g. from ParentPrincipal) to derive family_id."""
    global _custom_family_id_resolver
    _custom_family_id_resolver = resolver


def set_oidc_verifier(verifier: OidcVerifier | None) -> None:
    """Inject a verifier for internal Cloud Run OIDC bearer tokens."""
    global _custom_oidc_verifier
    _custom_oidc_verifier = verifier


def get_oidc_verifier() -> OidcVerifier | None:
    """Return the active internal OIDC verifier hook, if configured."""
    return _custom_oidc_verifier


def _resolve_family_id(
    request: Request,
    x_family_id: str | None = Header(default=None, alias="X-Family-Id"),
) -> str:
    if _custom_family_id_resolver is not None:
        return _custom_family_id_resolver(request)
    if x_family_id and x_family_id.strip():
        return x_family_id.strip()
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing family identity",
    )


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


class QuarantineListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family_id: str
    items: list[QuarantineItem]


class QuarantineReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approve: bool


@router.post("/a2a/parent-gate/evaluate", response_model=A2AParentGateResultV1)
async def evaluate_a2a_parent_gate(
    task: A2AParentGateTaskV1,
    _: None = Depends(_verify_internal_oidc),
) -> A2AParentGateResultV1:
    """Evaluate a candidate DailyPackV1 and enqueue QUARANTINED artifacts."""
    config = get_config()
    result = evaluate_pack_task(task, config=config, use_live_model=config.enable_live_ai)

    store = get_quarantine_store()
    pack_snapshot = {
        "pack_id": task.candidate_pack.pack_id,
        "date_ist": task.candidate_pack.date_ist,
        "scene_count": len(task.candidate_pack.scenes),
    }

    if result.pack_verdict.verdict == Verdict.QUARANTINED:
        store.put_item(
            task.family_id,
            result.pack_verdict.artifact_id,
            task_id=task.task_id,
            pack_id=task.candidate_pack.pack_id,
            verdict=Verdict.QUARANTINED,
            reasons=result.pack_verdict.reasons,
            confidence=result.pack_verdict.confidence,
            content_snapshot=pack_snapshot,
        )

    for scene_verdict, scene in zip(result.scene_verdicts, task.candidate_pack.scenes, strict=False):
        if scene_verdict.verdict == Verdict.QUARANTINED:
            store.put_item(
                task.family_id,
                scene_verdict.artifact_id,
                task_id=task.task_id,
                pack_id=task.candidate_pack.pack_id,
                scene_id=scene.scene_id,
                verdict=Verdict.QUARANTINED,
                reasons=scene_verdict.reasons,
                confidence=scene_verdict.confidence,
                content_snapshot={
                    "scene_id": scene.scene_id,
                    "module": scene.module.value,
                    "mama_prompt": scene.mama_prompt,
                },
            )

    return result


@router.get("/v1/parent/quarantine", response_model=QuarantineListResponse)
async def list_quarantine_items(
    status_filter: QuarantineStatus | None = Query(default=None, alias="status"),
    family_id: str = Depends(_resolve_family_id),
) -> QuarantineListResponse:
    """List quarantined artifacts for the authenticated family tenant."""
    items = get_quarantine_store().list_for_family(family_id, status=status_filter)
    return QuarantineListResponse(family_id=family_id, items=items)


@router.post(
    "/v1/parent/quarantine/{artifact_id}/review",
    response_model=QuarantineItem,
)
async def review_quarantine_item(
    artifact_id: str,
    body: QuarantineReviewRequest,
    family_id: str = Depends(_resolve_family_id),
) -> QuarantineItem:
    """Apply a 1-tap parent approve or reject decision."""
    updated = get_quarantine_store().review_item(
        family_id=family_id,
        artifact_id=artifact_id,
        approve=body.approve,
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Quarantined artifact not found",
        )
    return updated
