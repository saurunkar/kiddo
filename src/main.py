"""Unified Mama Educator Cloud Run service entrypoint.

Supports SERVICE_ROLE=api | worker | parent-agent | all so one immutable
Artifact Registry digest powers all three Cloud Run services in asia-south1.
"""

from __future__ import annotations

import json
import mimetypes
import os
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.responses import FileResponse, JSONResponse

from src.auth import builder_router, get_parent_principal, parent_router
from src.auth.cookies import is_https_request
from src.auth.dependencies import (
    ParentPrincipal,
    assert_family_access,
    require_totp_active,
)
from src.book_ingest.router import (
    router as book_ingest_router,
    set_family_id_resolver as set_book_family_id_resolver,
)
from src.config import get_config
from src.contracts.models import DailyPackV1, LanguageTag, ModuleId, UsageQuotaLedgerV1
from src.evergreen.catalog_store import get_catalog_store
from src.evergreen.factory import hydrate_pack_for_child
from src.evergreen.router import router as evergreen_router
from src.live_voice.live4_service import LiveVoiceSessionManager
from src.live_voice.router import LiveVoiceDependencies, create_live_voice_router
from src.live_voice.tts_service import PublicTtsRequest, synthesize_mama_tts
from src.observability import configure_logging, configure_tracing, extract_trace_context
from src.pack_planner.router import router as pack_planner_router
from src.parent_agent.a2a_server import mount_a2a_parent_gate_routes
from src.parent_agent.router import (
    QuarantineListResponse,
    QuarantineReviewRequest,
    evaluate_a2a_parent_gate,
    get_oidc_verifier as get_parent_gate_oidc_verifier,
    router as parent_agent_router,
)
from src.parent_agent.store import QuarantineItem, QuarantineStatus, get_quarantine_store
from src.profiles.router import get_decrypted_child_profile, router as profiles_router
from src.quotas.quota_service import (
    current_date_ist,
    get_effective_limits,
    get_or_create_quota_ledger,
    is_circuit_open,
)
from src.quotas.rate_limiter import check_rate_limit
from src.storage.repository import get_storage
from src.timer.router import router as timer_router
from src.timer.service import get_or_init_ledger

APP_VERSION = "1.1.0"
REPO_ROOT = Path(__file__).resolve().parent.parent

CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self' https://accounts.google.com/gsi/client; "
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; "
    "font-src 'self' data:; "
    "img-src 'self' data: blob: https://*.googleusercontent.com; "
    "media-src 'self' blob: data:; "
    "connect-src 'self' wss://generativelanguage.googleapis.com https://accounts.google.com; "
    "frame-src https://accounts.google.com/gsi/; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "object-src 'none'"
)
PERMISSIONS_POLICY = "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)"
HSTS_VALUE = "max-age=63072000; includeSubDomains"

_EXPLICIT_MEDIA_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".woff2": "font/woff2",
    ".gz": "application/gzip",
}

_NON_SPA_PREFIXES: frozenset[str] = frozenset(
    {
        "v1",
        "internal",
        "a2a",
        ".well-known",
        "healthz",
        "catalog",
        "assets",
        "icons",
        "docs",
        "redoc",
        "openapi.json",
    }
)

logger = configure_logging("mama.service")
tracer = configure_tracing()
_live_voice_manager = LiveVoiceSessionManager()


def _is_no_store_api_path(path: str) -> bool:
    if path == "/v1/public/tts":
        return False
    return (
        path == "/v1"
        or path.startswith("/v1/")
        or path == "/internal"
        or path.startswith("/internal/")
        or path == "/a2a"
        or path.startswith("/a2a/")
    )


def _apply_security_headers(request: Request, response: Response) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = PERMISSIONS_POLICY
    response.headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY
    if is_https_request(request):
        response.headers["Strict-Transport-Security"] = HSTS_VALUE
    if _is_no_store_api_path(request.url.path):
        response.headers["Cache-Control"] = "no-store"


def _resolve_media_type(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    if ext in _EXPLICIT_MEDIA_TYPES:
        return _EXPLICIT_MEDIA_TYPES[ext]
    guessed, _ = mimetypes.guess_type(file_path.name)
    return guessed or "application/octet-stream"


def _resolve_safe_static_file(base_dir: Path, rel_path: str) -> Path:
    """Strictly resolve a read-only file inside base_dir, blocking all path traversal."""
    if not rel_path or "\x00" in rel_path or "\\" in rel_path or ":" in rel_path:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden path")
    if rel_path.startswith("/"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden path")

    segments = rel_path.split("/")
    if any(seg in ("", ".", "..") for seg in segments):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Path traversal blocked")

    if not base_dir.is_dir():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    base_resolved = base_dir.resolve()
    cursor = base_resolved
    for seg in segments:
        cursor = cursor / seg
        if cursor.is_symlink():
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden symlink")

    candidate = cursor.resolve()
    if not candidate.is_relative_to(base_resolved) or candidate == base_resolved:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Path traversal blocked")
    if not candidate.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    return candidate


def _serve_static_file(
    base_dir: Path,
    rel_path: str,
    *,
    cache_control: str = "public, max-age=86400",
    extra_headers: dict[str, str] | None = None,
) -> FileResponse:
    candidate = _resolve_safe_static_file(base_dir, rel_path)
    headers = {"Cache-Control": cache_control}
    if extra_headers:
        headers.update(extra_headers)
    return FileResponse(
        path=candidate,
        media_type=_resolve_media_type(candidate),
        headers=headers,
    )


def _get_web_dist_dir() -> Path:
    override = os.getenv("MAMA_WEB_DIST_DIR", "").strip()
    if override:
        return Path(override)
    return REPO_ROOT / "web" / "dist"


def _get_catalog_dir() -> Path:
    configured = Path(get_config().catalog_dir)
    if configured.is_absolute():
        return configured
    cwd_candidate = Path.cwd() / configured
    if cwd_candidate.is_dir():
        return cwd_candidate
    return REPO_ROOT / configured


def _resolve_book_family_id(request: Request) -> str:
    state_fid = getattr(request.state, "family_id", None)
    if isinstance(state_fid, str) and state_fid.strip():
        return state_fid.strip()
    hdr_fid = request.headers.get("X-Family-Id", "").strip()
    if hdr_fid:
        return hdr_fid
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing family identity",
    )


def _build_live_voice_deps() -> LiveVoiceDependencies:
    def _get_child(family_id: str, child_id: str) -> Any:
        return get_decrypted_child_profile(get_storage(), family_id, child_id)

    def _get_consent(family_id: str) -> Any:
        from src.contracts.models import ConsentReceiptV1

        storage = get_storage()
        receipts = [ConsentReceiptV1.model_validate(d) for d in storage.list_consents(family_id)]
        receipts.sort(key=lambda r: r.accepted_at, reverse=True)
        return next((r for r in receipts if r.revoked_at is None), None)

    def _get_timer(family_id: str, child_id: str) -> Any:
        return get_or_init_ledger(get_storage(), family_id, child_id, date_ist=current_date_ist())

    def _get_quota(family_id: str) -> UsageQuotaLedgerV1 | None:
        return get_or_create_quota_ledger(get_storage(), family_id, date_ist=current_date_ist())

    def _quota_allows(ledger: UsageQuotaLedgerV1 | None) -> bool:
        if ledger is None:
            return True
        limits = get_effective_limits(ledger)
        return ledger.live_voice_sec_used < limits["live_voice_sec_daily"]

    def _rate_limiter(child_or_family_id: str, route: str) -> bool:
        try:
            route_key = "voice_live_token" if "voice" in route else "parent_api"
            check_rate_limit(route_key, child_or_family_id)
            return True
        except HTTPException:
            return False

    return LiveVoiceDependencies(
        session_manager=_live_voice_manager,
        config_provider=get_config,
        get_child_profile=_get_child,
        get_consent_receipt=_get_consent,
        get_timer_ledger=_get_timer,
        get_quota_ledger=_get_quota,
        quota_allows=_quota_allows,
        rate_limiter=_rate_limiter,
        is_circuit_breaker_open=lambda: is_circuit_open(get_storage(), date_ist=current_date_ist()),
    )


def create_app(service_role: str | None = None) -> FastAPI:
    """Create the FastAPI application configured for the requested SERVICE_ROLE."""
    role = (service_role or os.getenv("SERVICE_ROLE", "all")).strip().lower().replace("_", "-")
    application = FastAPI(title="Mama Educator API", version=APP_VERSION)

    @application.middleware("http")
    async def trace_and_ip_guard_middleware(request: Request, call_next: Any) -> Response:
        ctx = extract_trace_context(request.headers)
        with tracer.start_as_current_span(f"{request.method} {request.url.path}", context=ctx):
            path = request.url.path
            raw_path_bytes = request.scope.get("raw_path") or b""
            raw_path_lower = raw_path_bytes.decode("latin-1", errors="ignore").lower()
            if (
                path.startswith("/catalog/")
                or path.startswith("/assets/")
                or path.startswith("/icons/")
            ) and ("%2e%2e" in raw_path_lower or "%5c" in raw_path_lower or ".." in raw_path_lower):
                blocked = JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": "Path traversal blocked"},
                )
                _apply_security_headers(request, blocked)
                return blocked

            # Tier 1 anonymous IP rate limit on public /v1/* routes (skips /healthz).
            if path.startswith("/v1/") and get_config().env != "test":
                client_ip = request.client.host if request.client else "unknown"
                bucket_key = (
                    "ip_auth"
                    if (path.startswith("/v1/parent/totp") or path.startswith("/v1/parent/auth"))
                    else "ip_general"
                )
                try:
                    check_rate_limit(bucket_key, client_ip)
                except HTTPException as exc:
                    err_resp = JSONResponse(
                        status_code=exc.status_code,
                        content={"detail": exc.detail},
                        headers=dict(exc.headers or {}),
                    )
                    _apply_security_headers(request, err_resp)
                    return err_resp

            response: Response = await call_next(request)
            _apply_security_headers(request, response)
            logger.info(
                "request_completed",
                extra={
                    "structured": {
                        "method": request.method,
                        "path": path,
                        "status": response.status_code,
                        "role": role,
                    }
                },
            )
            return response

    @application.get("/healthz")
    async def healthz() -> dict[str, str]:
        cfg = get_config()
        return {
            "status": "ok",
            "service": cfg.service_name,
            "role": role,
            "region": cfg.gcp_region,
            "vertex_ai_location": cfg.vertex_ai_location,
        }

    if role in {"api", "all"}:
        set_book_family_id_resolver(_resolve_book_family_id)

        @application.get("/v1/public/client-config")
        async def get_public_client_config() -> dict[str, Any]:
            cfg = get_config()
            return {
                "google_web_client_id": cfg.web_client_id,
                "app_version": APP_VERSION,
                "supported_languages": [lang.value for lang in LanguageTag],
                "modules": [mod.value for mod in ModuleId],
            }

        @application.post("/v1/public/tts")
        async def post_public_tts(body: PublicTtsRequest) -> Response:
            result = synthesize_mama_tts(
                body.text,
                body.language_tag,
                config=get_config(),
            )
            return Response(
                content=result.audio_bytes,
                media_type=result.mime_type,
                headers={
                    "Cache-Control": "public, max-age=86400",
                    "X-Mama-TTS-Provider": result.provider,
                    "X-Mama-TTS-Cache": "HIT" if result.cache_hit else "MISS",
                },
            )

        application.include_router(parent_router)
        application.include_router(builder_router)
        application.include_router(profiles_router)
        application.include_router(timer_router)
        application.include_router(evergreen_router)

        async def _guard_voice_routes(
            request: Request,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> ParentPrincipal:
            if request.method.upper() == "POST" and request.url.path.endswith("/live-token"):
                require_totp_active(principal)
                raw_body = await request.body()
                if raw_body:
                    try:
                        parsed = json.loads(raw_body)
                    except Exception:
                        parsed = None
                    if isinstance(parsed, dict) and parsed.get("family_id"):
                        assert_family_access(principal, str(parsed["family_id"]))
            elif request.method.upper() == "DELETE":
                child_id = request.query_params.get("child_id") or request.headers.get("X-Child-Id")
                if child_id:
                    child_doc = get_storage().get_child(child_id)
                    if child_doc is not None and child_doc.get("family_id") != principal.family_id:
                        assert_family_access(principal, str(child_doc.get("family_id", "")))
            return principal

        application.include_router(
            create_live_voice_router(deps_provider=_build_live_voice_deps),
            dependencies=[Depends(_guard_voice_routes)],
        )

        # Hydrated per-child pack endpoint: serves ADK-synthesized personalized pack when
        # pre-planned or when active family ConceptCards exist, else Evergreen 540-pack catalog!
        @application.get("/v1/evergreen/child/{child_id}/today", response_model=DailyPackV1)
        async def get_hydrated_child_today_pack(
            child_id: str,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> DailyPackV1:
            check_rate_limit("packs_api", principal.family_id)
            storage = get_storage()
            child = get_decrypted_child_profile(storage, principal.family_id, child_id)
            if child is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")
            day_idx = ((child.curriculum_day_index - 1) % 180) + 1
            cached_doc = storage.get_doc(
                "daily_packs",
                f"{principal.family_id}:{child_id}:d{day_idx:03d}",
            )
            if cached_doc and isinstance(cached_doc.get("pack"), dict):
                try:
                    cached_pack = DailyPackV1.model_validate(cached_doc["pack"])
                    return hydrate_pack_for_child(cached_pack, child)
                except Exception:
                    pass

            from src.book_ingest.store import get_book_ingest_store

            active_cards = get_book_ingest_store().list_cards(principal.family_id)
            if active_cards:
                from src.pack_planner.planner import plan_daily_pack

                cfg = get_config()
                redacted_child = child.model_copy(update={"display_name": "Child"})
                planned_pack, _, used_fallback = plan_daily_pack(
                    redacted_child,
                    active_cards,
                    date_ist=current_date_ist(),
                    use_live_model=cfg.enable_live_ai,
                    config=cfg,
                )
                if not used_fallback:
                    storage.put_doc(
                        "daily_packs",
                        f"{principal.family_id}:{child_id}:d{day_idx:03d}",
                        {
                            "family_id": principal.family_id,
                            "child_id": child_id,
                            "day_index": day_idx,
                            "date_ist": current_date_ist(),
                            "pack": planned_pack.model_dump(mode="json"),
                        },
                    )
                return hydrate_pack_for_child(planned_pack, child)

            store = get_catalog_store()
            pack = store.get_pack(child.age_years, day_idx)
            if pack is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Evergreen pack not found",
                )
            return hydrate_pack_for_child(pack, child)

        # Authenticated quarantine review endpoints bound to ParentPrincipal.
        @application.get("/v1/parent/quarantine", response_model=QuarantineListResponse)
        async def list_parent_quarantine(
            status_filter: QuarantineStatus = Query(default="PENDING", alias="status"),
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> QuarantineListResponse:
            check_rate_limit("parent_api", principal.family_id)
            items = get_quarantine_store().list_for_family(
                principal.family_id, status=status_filter
            )
            return QuarantineListResponse(family_id=principal.family_id, items=items)

        @application.post("/v1/parent/quarantine/{artifact_id}/review", response_model=QuarantineItem)
        async def review_parent_quarantine(
            artifact_id: str,
            body: QuarantineReviewRequest,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> QuarantineItem:
            check_rate_limit("parent_api", principal.family_id)
            item = get_quarantine_store().review_item(
                principal.family_id, artifact_id, body.approve
            )
            if item is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Quarantine item not found",
                )
            return item

        # Mount book-ingest endpoints protected by ParentPrincipal + active TOTP gate on paid AI.
        def _require_family_match(
            request: Request,
            principal: ParentPrincipal = Depends(get_parent_principal),
        ) -> ParentPrincipal:
            request.state.family_id = principal.family_id
            hdr_family = request.headers.get("X-Family-Id")
            if hdr_family:
                assert_family_access(principal, hdr_family)
            if request.url.path in {"/v1/books/upload-url", "/v1/books/ingest"}:
                require_totp_active(principal)
            return principal

        application.include_router(
            book_ingest_router,
            dependencies=[Depends(_require_family_match)],
        )

        # Read-only Evergreen 540-pack catalog asset & bundle serving (strict traversal guard).
        @application.get("/catalog/evergreen_v1/{rel_path:path}", include_in_schema=False)
        async def serve_evergreen_catalog_file(rel_path: str) -> FileResponse:
            return _serve_static_file(
                _get_catalog_dir(),
                rel_path,
                cache_control="public, max-age=86400",
            )

        # Static PWA bundle endpoints when web/dist is present.
        @application.get("/assets/{rel_path:path}", include_in_schema=False)
        async def serve_pwa_asset(rel_path: str) -> FileResponse:
            return _serve_static_file(
                _get_web_dist_dir() / "assets",
                rel_path,
                cache_control="public, max-age=31536000, immutable",
            )

        @application.get("/icons/{rel_path:path}", include_in_schema=False)
        async def serve_pwa_icon(rel_path: str) -> FileResponse:
            return _serve_static_file(
                _get_web_dist_dir() / "icons",
                rel_path,
                cache_control="public, max-age=86400",
            )

        @application.get("/manifest.webmanifest", include_in_schema=False)
        async def serve_pwa_manifest() -> FileResponse:
            return _serve_static_file(
                _get_web_dist_dir(),
                "manifest.webmanifest",
                cache_control="no-cache",
            )

        @application.get("/sw.js", include_in_schema=False)
        async def serve_pwa_service_worker() -> FileResponse:
            return _serve_static_file(
                _get_web_dist_dir(),
                "sw.js",
                cache_control="no-cache",
                extra_headers={"Service-Worker-Allowed": "/"},
            )

        @application.get("/", include_in_schema=False)
        @application.get("/index.html", include_in_schema=False)
        async def serve_pwa_index() -> FileResponse:
            return _serve_static_file(
                _get_web_dist_dir(),
                "index.html",
                cache_control="no-cache",
            )

    if role in {"worker", "all"}:
        application.include_router(pack_planner_router)
        if role == "worker":
            application.include_router(evergreen_router)
            application.include_router(book_ingest_router)

    if role == "parent-agent":
        application.include_router(parent_agent_router)
        mount_a2a_parent_gate_routes(
            application,
            oidc_verifier_getter=get_parent_gate_oidc_verifier,
        )
    elif role == "all":
        application.post("/a2a/parent-gate/evaluate")(evaluate_a2a_parent_gate)
        mount_a2a_parent_gate_routes(
            application,
            oidc_verifier_getter=get_parent_gate_oidc_verifier,
        )

    if role in {"api", "all"}:
        @application.get("/{spa_path:path}", include_in_schema=False)
        async def serve_pwa_spa_fallback(spa_path: str) -> FileResponse:
            if not spa_path:
                return _serve_static_file(
                    _get_web_dist_dir(),
                    "index.html",
                    cache_control="no-cache",
                )
            first_seg = spa_path.split("/", 1)[0].strip().lower()
            if first_seg in _NON_SPA_PREFIXES:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
            if "\x00" in spa_path or "\\" in spa_path or ".." in spa_path.split("/"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Path traversal blocked",
                )

            dist_dir = _get_web_dist_dir()
            if not dist_dir.is_dir():
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

            # Serve top-level static file if it exists (e.g. favicon.svg), else SPA index.html
            # only when the path does not look like a missing static asset file.
            last_seg = spa_path.rsplit("/", 1)[-1]
            if "." in last_seg:
                return _serve_static_file(dist_dir, spa_path, cache_control="public, max-age=3600")
            return _serve_static_file(dist_dir, "index.html", cache_control="no-cache")

    return application


app = create_app()
