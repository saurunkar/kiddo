"""Multi-child profile CRUD router with VPC gating and AES-256-GCM PII encryption."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from src.auth.dependencies import (
    ParentPrincipal,
    get_parent_principal,
    require_totp_elevated,
    set_server_time_header,
)
from src.contracts.models import (
    AgeYears,
    ChildProfileV1,
    ConsentReceiptV1,
    FamilySettingsV1,
    LanguageTag,
    ModuleId,
)
from src.quotas.rate_limiter import check_rate_limit
from src.quotas.telemetry import emit_telemetry
from src.storage.crypto import decrypt_pii, encrypt_pii
from src.storage.repository import StorageBackend, get_storage

logger = logging.getLogger("mama.profiles")

router = APIRouter(prefix="/v1/parent/children", tags=["child-profiles"])

MAX_CHILDREN_PER_FAMILY = 5


class ChildCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=64)
    age_years: AgeYears
    avatar_id: str = Field(default="avatar_mango", min_length=1, max_length=64)
    preferred_languages: list[LanguageTag] = Field(
        default_factory=lambda: [LanguageTag.EN_IN], min_length=1, max_length=5
    )
    cap_minutes: int = Field(default=15, ge=1, le=30)
    enabled_modules: list[ModuleId] = Field(
        default_factory=lambda: list(ModuleId), min_length=1
    )
    curriculum_day_index: int = Field(default=1, ge=1, le=365)


class ChildUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, min_length=1, max_length=64)
    age_years: AgeYears | None = None
    avatar_id: str | None = Field(default=None, min_length=1, max_length=64)
    preferred_languages: list[LanguageTag] | None = Field(
        default=None, min_length=1, max_length=5
    )
    cap_minutes: int | None = Field(default=None, ge=1, le=30)
    enabled_modules: list[ModuleId] | None = Field(default=None, min_length=1)
    curriculum_day_index: int | None = Field(default=None, ge=1, le=365)


def _child_aad(family_id: str, child_id: str) -> str:
    return f"child:{family_id}:{child_id}"


def _require_real_name_consent(storage: StorageBackend, family_id: str) -> None:
    receipts = [
        ConsentReceiptV1.model_validate(doc)
        for doc in storage.list_consents(family_id)
    ]
    receipts.sort(key=lambda r: r.accepted_at, reverse=True)
    active = next((r for r in receipts if r.revoked_at is None), None)
    if active is None:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "VPC_REQUIRED",
                "message": "Verifiable Parental Consent is required before creating child profiles",
            },
        )
    if not active.allow_real_name:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "REAL_NAME_NOT_CONSENTED",
                "message": "Parent has not consented to storing a child's real display name",
            },
        )


def _serialize_encrypted_child(profile: ChildProfileV1) -> dict[str, Any]:
    doc = profile.model_dump(mode="json")
    doc["display_name"] = encrypt_pii(
        profile.display_name, aad=_child_aad(profile.family_id, profile.child_id)
    )
    doc["display_name_encrypted"] = True
    return doc


def _deserialize_child(doc: dict[str, Any]) -> ChildProfileV1:
    family_id = str(doc["family_id"])
    child_id = str(doc["child_id"])
    raw_name = str(doc["display_name"])
    is_encrypted = bool(doc.get("display_name_encrypted", False))
    plain_name = (
        decrypt_pii(raw_name, aad=_child_aad(family_id, child_id))
        if is_encrypted
        else raw_name
    )
    clean_doc = {k: v for k, v in doc.items() if k != "display_name_encrypted"}
    clean_doc["display_name"] = plain_name
    return ChildProfileV1.model_validate(clean_doc)


def get_decrypted_child_profile(
    storage: StorageBackend, family_id: str, child_id: str
) -> ChildProfileV1 | None:
    """Helper for parent/hydration flows to fetch a tenant-verified decrypted child."""
    doc = storage.get_child(child_id)
    if doc is None or doc.get("family_id") != family_id:
        return None
    return _deserialize_child(doc)


def _apply_rl_headers(response: Response, headers: dict[str, str]) -> None:
    for key, value in headers.items():
        response.headers[key] = value


@router.post("", status_code=201)
def create_child(
    body: ChildCreateRequest,
    response: Response,
    principal: ParentPrincipal = Depends(require_totp_elevated),
) -> dict[str, Any]:
    """Create a sibling ChildProfileV1 (1..5 per family, VPC + TOTP elevated)."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    now_utc = set_server_time_header(response)
    storage = get_storage()

    _require_real_name_consent(storage, principal.family_id)

    def _create_txn() -> ChildProfileV1:
        family_doc = storage.get_family(principal.family_id)
        max_children = MAX_CHILDREN_PER_FAMILY
        if family_doc is not None:
            family = FamilySettingsV1.model_validate(family_doc)
            max_children = min(family.max_children, MAX_CHILDREN_PER_FAMILY)

        existing = storage.list_children(principal.family_id)
        if len(existing) >= max_children:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "CHILD_LIMIT_EXCEEDED",
                    "message": f"Maximum of {max_children} children per family allowed",
                    "max_children": max_children,
                },
            )

        child_id = f"ch-{uuid.uuid4().hex[:16]}"
        profile = ChildProfileV1(
            child_id=child_id,
            family_id=principal.family_id,
            display_name=body.display_name.strip(),
            age_years=body.age_years,
            avatar_id=body.avatar_id,
            preferred_languages=body.preferred_languages,
            cap_minutes=body.cap_minutes,
            enabled_modules=body.enabled_modules,
            curriculum_day_index=body.curriculum_day_index,
            created_at=now_utc,
        )
        storage.put_child(child_id, _serialize_encrypted_child(profile))
        return profile

    created = storage.run_transaction(_create_txn)
    emit_telemetry(
        "child_profile_created",
        principal.family_id,
        child_id=created.child_id,
        metadata={"age_years": created.age_years, "cap_minutes": created.cap_minutes},
        storage=storage,
    )
    logger.info(
        "child_profile_created family_id=%s child_id=%s age_years=%s",
        principal.family_id,
        created.child_id,
        created.age_years,
    )
    return created.model_dump(mode="json")


@router.get("")
def list_children(
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """List decrypted child profiles scoped to the authenticated parent's family."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    set_server_time_header(response)
    storage = get_storage()
    children = [
        _deserialize_child(doc).model_dump(mode="json")
        for doc in storage.list_children(principal.family_id)
    ]
    return {"family_id": principal.family_id, "children": children}


@router.get("/{child_id}")
def get_child(
    child_id: str,
    response: Response,
    principal: ParentPrincipal = Depends(get_parent_principal),
) -> dict[str, Any]:
    """Fetch a single decrypted child profile belonging to the parent's family."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    set_server_time_header(response)
    storage = get_storage()
    profile = get_decrypted_child_profile(storage, principal.family_id, child_id)
    if profile is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "CHILD_NOT_FOUND", "message": "Child profile not found"},
        )
    return profile.model_dump(mode="json")


@router.put("/{child_id}")
@router.patch("/{child_id}")
def update_child(
    child_id: str,
    body: ChildUpdateRequest,
    response: Response,
    principal: ParentPrincipal = Depends(require_totp_elevated),
) -> dict[str, Any]:
    """Update a child profile (TOTP elevated, VPC checked when updating name)."""
    _apply_rl_headers(response, check_rate_limit("parent_api", principal.family_id))
    set_server_time_header(response)
    storage = get_storage()

    if body.display_name is not None:
        _require_real_name_consent(storage, principal.family_id)

    def _update_txn(
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any] | None, ChildProfileV1 | None]:
        if current is None or current.get("family_id") != principal.family_id:
            return current, None
        existing = _deserialize_child(current)
        updates = body.model_dump(exclude_none=True)
        if "display_name" in updates:
            updates["display_name"] = updates["display_name"].strip()
        updated = existing.model_copy(update=updates)
        return _serialize_encrypted_child(updated), updated

    updated_profile = storage.update_in_transaction("children", child_id, _update_txn)
    if updated_profile is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "CHILD_NOT_FOUND", "message": "Child profile not found"},
        )

    emit_telemetry(
        "child_profile_updated",
        principal.family_id,
        child_id=child_id,
        metadata={"cap_minutes": updated_profile.cap_minutes},
        storage=storage,
    )
    logger.info(
        "child_profile_updated family_id=%s child_id=%s",
        principal.family_id,
        child_id,
    )
    return updated_profile.model_dump(mode="json")
