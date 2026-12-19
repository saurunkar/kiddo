"""Upload magic-byte validation, PDF guards, and Pillow EXIF/metadata stripping."""

from __future__ import annotations

from io import BytesIO

from PIL import Image, PngImagePlugin
from pypdf import PdfReader

MAX_UPLOAD_BYTES = 15_728_640  # 15 MiB
MAX_PDF_PAGES = 30
MAX_IMAGE_PIXELS = 40_000_000
MAX_PDF_DECOMPRESSED_BYTES = 32 * 1024 * 1024  # 32 MiB decompression bomb guard
MAX_PDF_EXPANSION_RATIO = 100.0

ALLOWED_MIME_TYPES: frozenset[str] = frozenset(
    {
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf",
    }
)


class UploadValidationError(ValueError):
    """Raised when an uploaded image or PDF fails security or quota validation."""

    def __init__(self, message: str, *, code: str = "INVALID_UPLOAD") -> None:
        super().__init__(message)
        self.code = code


def _normalize_mime(mime: str) -> str:
    cleaned = mime.split(";", 1)[0].strip().lower()
    if cleaned == "image/jpg":
        return "image/jpeg"
    return cleaned


def _detect_magic_mime(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def validate_upload_bytes(
    data: bytes,
    declared_mime: str,
    *,
    max_bytes: int = MAX_UPLOAD_BYTES,
    max_pdf_pages: int = MAX_PDF_PAGES,
) -> tuple[str, int]:
    """Validate magic bytes, MIME match, size cap, and PDF page/decompression limits.

    Returns `(detected_mime, page_count)`.
    """
    if not data:
        raise UploadValidationError("Upload payload is empty", code="EMPTY_UPLOAD")

    if len(data) > max_bytes:
        raise UploadValidationError(
            f"Upload exceeds maximum size of {max_bytes} bytes",
            code="UPLOAD_TOO_LARGE",
        )

    normalized_declared = _normalize_mime(declared_mime)
    if normalized_declared not in ALLOWED_MIME_TYPES:
        raise UploadValidationError(
            f"Unsupported MIME type: {normalized_declared}",
            code="UNSUPPORTED_MIME",
        )

    detected_mime = _detect_magic_mime(data)
    if detected_mime is None:
        raise UploadValidationError(
            "Unrecognized or unsupported file magic bytes",
            code="INVALID_MAGIC_BYTES",
        )

    if detected_mime != normalized_declared:
        raise UploadValidationError(
            f"MIME mismatch: declared {normalized_declared}, detected {detected_mime}",
            code="MIME_MISMATCH",
        )

    if detected_mime == "application/pdf":
        return _validate_pdf_bytes(data, max_pdf_pages=max_pdf_pages)

    _validate_image_bytes(data)
    return detected_mime, 1


def _validate_image_bytes(data: bytes) -> None:
    try:
        with Image.open(BytesIO(data)) as img:
            width, height = img.size
            if width <= 0 or height <= 0:
                raise UploadValidationError("Image has invalid dimensions", code="INVALID_IMAGE")
            if width * height > MAX_IMAGE_PIXELS:
                raise UploadValidationError(
                    "Image dimensions exceed decompression safety limit",
                    code="IMAGE_TOO_LARGE",
                )
            img.verify()
    except UploadValidationError:
        raise
    except Exception as exc:
        raise UploadValidationError(
            f"Corrupt or unreadable image payload: {type(exc).__name__}",
            code="CORRUPT_IMAGE",
        ) from exc


def _validate_pdf_bytes(data: bytes, *, max_pdf_pages: int) -> tuple[str, int]:
    try:
        reader = PdfReader(BytesIO(data), strict=False)
    except Exception as exc:
        raise UploadValidationError(
            f"Corrupt or unreadable PDF payload: {type(exc).__name__}",
            code="CORRUPT_PDF",
        ) from exc

    if reader.is_encrypted:
        raise UploadValidationError("Encrypted PDFs are not supported", code="ENCRYPTED_PDF")

    page_count = len(reader.pages)
    if page_count < 1:
        raise UploadValidationError("PDF contains zero pages", code="EMPTY_PDF")
    if page_count > max_pdf_pages:
        raise UploadValidationError(
            f"PDF page count {page_count} exceeds limit of {max_pdf_pages}",
            code="PDF_PAGE_LIMIT_EXCEEDED",
        )

    # Decompression guard across PDF page content streams.
    total_decompressed = 0
    for page in reader.pages:
        contents = page.get_contents()
        if contents is None:
            continue
        try:
            raw_stream = contents.get_data()
        except Exception as exc:
            raise UploadValidationError(
                f"Failed to inspect PDF content stream: {type(exc).__name__}",
                code="CORRUPT_PDF_STREAM",
            ) from exc
        total_decompressed += len(raw_stream)
        if total_decompressed > MAX_PDF_DECOMPRESSED_BYTES:
            raise UploadValidationError(
                "PDF decompressed stream exceeds safety cap",
                code="PDF_DECOMPRESSION_LIMIT",
            )

    ratio = total_decompressed / max(1, len(data))
    if total_decompressed > 1_048_576 and ratio > MAX_PDF_EXPANSION_RATIO:
        raise UploadValidationError(
            "PDF compression expansion ratio exceeds safety limit",
            code="PDF_DECOMPRESSION_BOMB",
        )

    return "application/pdf", page_count


def extract_pdf_text_safely(data: bytes, *, max_chars: int = 40_000) -> str:
    """Extract text from a validated PDF with strict character truncation."""
    reader = PdfReader(BytesIO(data), strict=False)
    chunks: list[str] = []
    total = 0
    for page in reader.pages:
        text = page.extract_text() or ""
        if not text:
            continue
        remaining = max_chars - total
        if remaining <= 0:
            break
        snippet = text[:remaining]
        chunks.append(snippet)
        total += len(snippet)
    return "\n".join(chunks)


def strip_image_exif(image_bytes: bytes, output_format: str = "PNG") -> bytes:
    """Create a fresh RGB/RGBA pixel copy stripping ALL EXIF/GPS/XMP/IPTC/ICC metadata.

    Preserves exact pixel dimensions `(width, height)`.
    """
    fmt = output_format.strip().upper()
    if fmt == "JPG":
        fmt = "JPEG"
    if fmt not in {"PNG", "JPEG", "WEBP"}:
        raise UploadValidationError(
            f"Unsupported output image format: {output_format}",
            code="UNSUPPORTED_OUTPUT_FORMAT",
        )

    with Image.open(BytesIO(image_bytes)) as src:
        has_alpha = src.mode in {"RGBA", "LA"} or (
            src.mode == "P" and "transparency" in src.info
        )
        target_mode = "RGBA" if (has_alpha and fmt != "JPEG") else "RGB"
        converted = src.convert(target_mode)
        size = converted.size

        # Copy raw pixel bytes into a brand-new Image instance with zero inherited metadata.
        clean = Image.frombytes(target_mode, size, converted.tobytes())
        # Ensure clean.info is completely empty.
        clean.info = {}

    out = BytesIO()
    if fmt == "PNG":
        clean.save(out, format="PNG", pnginfo=PngImagePlugin.PngInfo(), optimize=False)
    elif fmt == "JPEG":
        clean.save(out, format="JPEG", quality=92, optimize=False)
    else:
        clean.save(out, format="WEBP", quality=90)
    return out.getvalue()
