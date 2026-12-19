"""FastAPI router for parent book upload-url, EXIF-stripped ingest, and concept cards."""

from __future__ import annotations

import base64
import email.policy
import uuid
from datetime import datetime, timedelta, timezone
from email.parser import BytesParser
from typing import Callable

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field

from src.config import get_config
from src.contracts.models import BookIngestionJobV1, ConceptCardV1, IngestionStatus
from src.book_ingest.extractor import extract_concept_card
from src.book_ingest.sanitizer import (
    ALLOWED_MIME_TYPES,
    MAX_PDF_PAGES,
    MAX_UPLOAD_BYTES,
    UploadValidationError,
    extract_pdf_text_safely,
    strip_image_exif,
    validate_upload_bytes,
)
from src.book_ingest.store import get_book_ingest_store

router = APIRouter(tags=["book-ingest"])

FamilyIdResolver = Callable[[Request], str]
_custom_family_id_resolver: FamilyIdResolver | None = None


def set_family_id_resolver(resolver: FamilyIdResolver | None) -> None:
    """Inject a resolver (e.g. from ParentPrincipal) to derive family_id."""
    global _custom_family_id_resolver
    _custom_family_id_resolver = resolver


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


class UploadUrlRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mime_type: str = Field(min_length=3, max_length=100)
    byte_size: int = Field(ge=1, le=MAX_UPLOAD_BYTES)
    page_count: int = Field(default=1, ge=1, le=MAX_PDF_PAGES)
    title_label: str = Field(default="Family Book", min_length=1, max_length=80)


class UploadUrlResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_id: str
    family_id: str
    quarantine_object_key: str
    upload_url: str
    upload_method: str = "PUT"
    required_headers: dict[str, str]
    raw_expires_at: datetime
    status: IngestionStatus


class IngestJsonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    declared_mime: str = Field(min_length=3, max_length=100)
    content_base64: str = Field(min_length=1)
    raw_text: str | None = Field(default=None, max_length=50_000)
    title_label: str = Field(default="Family Book", min_length=1, max_length=80)
    job_id: str | None = Field(default=None, min_length=1, max_length=128)
    ttl_days: int = Field(default=30, ge=1, le=90)


class IngestResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job: BookIngestionJobV1
    concept_card: ConceptCardV1
    sanitized_mime: str
    page_count: int
    exif_stripped: bool


class ConceptCardListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family_id: str
    cards: list[ConceptCardV1]


class DeleteCardResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    card_id: str
    deleted: bool


def _parse_multipart_payload(
    content_type: str,
    body: bytes,
) -> tuple[bytes, str, str, str | None, str | None, int]:
    """Parse multipart/form-data using stdlib email parser (no python-multipart dependency)."""
    raw_message = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    msg = BytesParser(policy=email.policy.default).parsebytes(raw_message)
    if not msg.is_multipart():
        raise UploadValidationError("Malformed multipart upload body", code="INVALID_MULTIPART")

    file_bytes: bytes | None = None
    declared_mime = ""
    title_label = "Family Book"
    raw_text: str | None = None
    job_id: str | None = None
    ttl_days = 30

    for part in msg.iter_parts():
        field_name = part.get_param("name", header="content-disposition")
        filename = part.get_filename()
        payload = part.get_payload(decode=True)
        if not isinstance(payload, (bytes, bytearray)):
            continue
        if field_name == "file" or filename:
            file_bytes = bytes(payload)
            declared_mime = part.get_content_type() or declared_mime
        elif field_name == "declared_mime":
            declared_mime = payload.decode("utf-8", errors="ignore").strip()
        elif field_name == "title_label":
            title_label = payload.decode("utf-8", errors="ignore").strip() or title_label
        elif field_name == "raw_text":
            raw_text = payload.decode("utf-8", errors="ignore")
        elif field_name == "job_id":
            candidate = payload.decode("utf-8", errors="ignore").strip()
            job_id = candidate or None
        elif field_name == "ttl_days":
            try:
                ttl_days = max(1, min(90, int(payload.decode("utf-8", errors="ignore").strip())))
            except ValueError:
                ttl_days = 30

    if file_bytes is None:
        raise UploadValidationError("Multipart payload missing file part", code="MISSING_FILE")
    return file_bytes, declared_mime, title_label, raw_text, job_id, ttl_days


@router.post("/v1/books/upload-url", response_model=UploadUrlResponse)
async def create_book_upload_url(
    body: UploadUrlRequest,
    family_id: str = Depends(_resolve_family_id),
) -> UploadUrlResponse:
    """Issue a scoped upload descriptor under uploads-quarantine/{family_id}/{job_id}."""
    normalized_mime = body.mime_type.split(";", 1)[0].strip().lower()
    if normalized_mime == "image/jpg":
        normalized_mime = "image/jpeg"
    if normalized_mime not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported MIME type: {normalized_mime}",
        )

    now = datetime.now(timezone.utc)
    raw_expires_at = now + timedelta(hours=24)
    job_id = f"job_{uuid.uuid4().hex[:16]}"
    object_key = f"uploads-quarantine/{family_id}/{job_id}"

    job = BookIngestionJobV1(
        job_id=job_id,
        family_id=family_id,
        mime_type=normalized_mime,
        byte_size=body.byte_size,
        page_count=body.page_count,
        exif_stripped=False,
        quarantine_object_key=object_key,
        status=IngestionStatus.PENDING,
        created_at=now,
        raw_expires_at=raw_expires_at,
    )
    get_book_ingest_store().save_job(job)

    config = get_config()
    upload_url = (
        f"https://storage.googleapis.com/{config.assets_bucket}/{object_key}"
        f"?upload_expires={int(raw_expires_at.timestamp())}&scope=quarantine"
    )
    return UploadUrlResponse(
        job_id=job_id,
        family_id=family_id,
        quarantine_object_key=object_key,
        upload_url=upload_url,
        required_headers={
            "Content-Type": normalized_mime,
            "X-Mama-Quarantine-TTL": "24h",
        },
        raw_expires_at=raw_expires_at,
        status=job.status,
    )


@router.post("/v1/books/ingest", response_model=IngestResponse)
async def ingest_book_upload(
    request: Request,
    family_id: str = Depends(_resolve_family_id),
) -> IngestResponse:
    """Validate, EXIF-strip, and extract a TTL-scoped ConceptCardV1 from upload bytes."""
    content_type = request.headers.get("content-type", "")
    raw_body = await request.body()

    try:
        if "multipart/form-data" in content_type.lower():
            file_bytes, declared_mime, title_label, raw_text, job_id, ttl_days = (
                _parse_multipart_payload(content_type, raw_body)
            )
        else:
            parsed = IngestJsonRequest.model_validate_json(raw_body)
            try:
                file_bytes = base64.b64decode(parsed.content_base64, validate=True)
            except Exception as exc:
                raise UploadValidationError(
                    "Invalid base64 payload",
                    code="INVALID_BASE64",
                ) from exc
            declared_mime = parsed.declared_mime
            title_label = parsed.title_label
            raw_text = parsed.raw_text
            job_id = parsed.job_id
            ttl_days = parsed.ttl_days

        detected_mime, page_count = validate_upload_bytes(file_bytes, declared_mime)
    except UploadValidationError as exc:
        http_status = (
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
            if exc.code == "UPLOAD_TOO_LARGE"
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=http_status, detail=f"{exc.code}: {exc}") from exc

    now = datetime.now(timezone.utc)
    resolved_job_id = job_id or f"job_{uuid.uuid4().hex[:16]}"
    object_key = f"uploads-quarantine/{family_id}/{resolved_job_id}"

    exif_stripped = False
    sanitized_image_bytes: bytes | None = None
    effective_raw_text = raw_text

    if detected_mime.startswith("image/"):
        sanitized_image_bytes = strip_image_exif(file_bytes, output_format="PNG")
        exif_stripped = True
    elif detected_mime == "application/pdf" and not effective_raw_text:
        effective_raw_text = extract_pdf_text_safely(file_bytes)

    config = get_config()
    card = extract_concept_card(
        family_id=family_id,
        job_id=resolved_job_id,
        raw_text=effective_raw_text,
        image_bytes=sanitized_image_bytes,
        title_label=title_label,
        ttl_days=ttl_days,
        use_live_model=config.enable_live_ai,
        config=config,
    )

    job = BookIngestionJobV1(
        job_id=resolved_job_id,
        family_id=family_id,
        mime_type=detected_mime,
        byte_size=len(file_bytes),
        page_count=page_count,
        exif_stripped=exif_stripped,
        quarantine_object_key=object_key,
        status=IngestionStatus.EXTRACTED,
        concept_card_ids=[card.card_id],
        created_at=now,
        raw_expires_at=now + timedelta(hours=24),
    )

    store = get_book_ingest_store()
    store.save_card(card)
    store.save_job(job)

    try:
        from src.quotas.quota_service import current_date_ist
        from src.tasks.dispatcher import dispatch_family_book_replan

        dispatch_family_book_replan(
            family_id=family_id,
            job_id=resolved_job_id,
            date_ist=current_date_ist(),
            traceparent=request.headers.get("traceparent"),
            config=config,
        )
    except Exception:
        pass

    return IngestResponse(
        job=job,
        concept_card=card,
        sanitized_mime=detected_mime,
        page_count=page_count,
        exif_stripped=exif_stripped,
    )


@router.get("/v1/books/concept-cards", response_model=ConceptCardListResponse)
async def list_concept_cards(
    family_id: str = Depends(_resolve_family_id),
) -> ConceptCardListResponse:
    """List active (non-expired, non-deleted) ConceptCardV1 items for the family."""
    cards = get_book_ingest_store().list_cards(family_id)
    return ConceptCardListResponse(family_id=family_id, cards=cards)


@router.delete("/v1/books/concept-cards/{card_id}", response_model=DeleteCardResponse)
async def delete_concept_card(
    card_id: str,
    family_id: str = Depends(_resolve_family_id),
) -> DeleteCardResponse:
    """Delete a ConceptCardV1 scoped to the authenticated family."""
    deleted = get_book_ingest_store().delete_card(family_id, card_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Concept card not found",
        )
    return DeleteCardResponse(card_id=card_id, deleted=True)
