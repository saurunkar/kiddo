"""Security, storage, cookie/CSRF, 20s timer lease, and PWA serving tests."""

from __future__ import annotations

import base64
import gzip
import io
import subprocess
import sys
import threading
import types
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from google.api_core.exceptions import NotFound, PreconditionFailed
from PIL import Image

from src.auth.cookies import (
    DEV_ELEVATED_COOKIE,
    DEV_SESSION_COOKIE,
    HOST_ELEVATED_COOKIE,
    HOST_SESSION_COOKIE,
    reset_cookie_secret_for_tests,
)
from src.auth.dependencies import create_test_parent_token
from src.auth.totp import generate_totp_code
from src.config import AppConfig, get_config
from src.contracts.models import (
    ChildProfileV1,
    InteractionType,
    LanguageTag,
    LockState,
    ModuleId,
    PackScene,
    VoiceTurnSpec,
)
from src.live_voice.live4_service import LiveVoiceSessionManager
from src.main import CONTENT_SECURITY_POLICY, HSTS_VALUE, PERMISSIONS_POLICY, create_app
from src.quotas.metrics import reset_metrics_for_tests
from src.quotas.rate_limiter import reset_rate_limiter_for_tests
from src.storage.crypto import reset_crypto_cache_for_tests
from src.storage.gcs_backend import GcsAtomicStorageBackend
from src.storage.repository import InMemoryStorageBackend, get_storage, set_storage_for_tests
from src.timer.service import (
    TIMER_LEASE_DURATION_SEC,
    apply_heartbeat,
    get_timer_lease,
    lease_state_key,
    set_paused,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
SCANNER_PATH = REPO_ROOT / "scripts" / "check_secrets.py"
TEST_JWT_SECRET = "test-only-pwa-jwt-secret-value-0001"


# ---------------------------------------------------------------------------
# In-memory GCS Fake with Real Generation Preconditions (412 / 404)
# ---------------------------------------------------------------------------


class _FakeGcsBlobSnapshot:
    def __init__(self, store: _FakeGcsBucket, name: str, generation: int, data: bytes) -> None:
        self._store = store
        self.name = name
        self.generation = generation
        self._snapshot_data = data

    def download_as_bytes(self, *, if_generation_match: int | None = None, **_: Any) -> bytes:
        return self._store._download(self.name, if_generation_match=if_generation_match)

    def delete(self, *, if_generation_match: int | None = None, **_: Any) -> None:
        self._store._delete(self.name, if_generation_match=if_generation_match)


class _FakeGcsBlobRef:
    def __init__(self, store: _FakeGcsBucket, name: str) -> None:
        self._store = store
        self.name = name

    def download_as_bytes(self, *, if_generation_match: int | None = None, **_: Any) -> bytes:
        return self._store._download(self.name, if_generation_match=if_generation_match)

    def upload_from_string(
        self,
        data: bytes | str,
        *,
        content_type: str = "application/json",
        if_generation_match: int | None = None,
        **_: Any,
    ) -> None:
        raw = data.encode("utf-8") if isinstance(data, str) else bytes(data)
        self._store._upload(
            self.name,
            raw,
            content_type=content_type,
            if_generation_match=if_generation_match,
        )

    def delete(self, *, if_generation_match: int | None = None, **_: Any) -> None:
        self._store._delete(self.name, if_generation_match=if_generation_match)


class _FakeGcsBucket:
    def __init__(self, name: str) -> None:
        self.name = name
        self._lock = threading.Lock()
        self._objects: dict[str, tuple[int, bytes, str]] = {}
        self._next_gen = 1
        self.injected_412_remaining = 0
        self.last_if_generation_match: list[int | None] = []

    def blob(self, name: str) -> _FakeGcsBlobRef:
        return _FakeGcsBlobRef(self, name)

    def get_blob(self, name: str) -> _FakeGcsBlobSnapshot | None:
        with self._lock:
            entry = self._objects.get(name)
            if entry is None:
                return None
            gen, data, _ = entry
            return _FakeGcsBlobSnapshot(self, name, gen, data)

    def _download(self, name: str, *, if_generation_match: int | None = None) -> bytes:
        with self._lock:
            entry = self._objects.get(name)
            if entry is None:
                raise NotFound(f"No such object: {name}")
            gen, data, _ = entry
            if if_generation_match is not None and gen != if_generation_match:
                raise PreconditionFailed(f"Generation mismatch: {gen} != {if_generation_match}")
            return data

    def _upload(
        self,
        name: str,
        data: bytes,
        *,
        content_type: str,
        if_generation_match: int | None,
    ) -> None:
        with self._lock:
            self.last_if_generation_match.append(if_generation_match)
            if self.injected_412_remaining > 0:
                self.injected_412_remaining -= 1
                raise PreconditionFailed("Simulated concurrent GCS write conflict")
            entry = self._objects.get(name)
            if if_generation_match is not None:
                if if_generation_match == 0 and entry is not None:
                    raise PreconditionFailed("Object already exists (if_generation_match=0)")
                if if_generation_match != 0 and (entry is None or entry[0] != if_generation_match):
                    raise PreconditionFailed("Object generation changed concurrently")
            gen = self._next_gen
            self._next_gen += 1
            self._objects[name] = (gen, data, content_type)

    def _delete(self, name: str, *, if_generation_match: int | None) -> None:
        with self._lock:
            entry = self._objects.get(name)
            if entry is None:
                raise NotFound(f"No such object: {name}")
            if if_generation_match is not None and entry[0] != if_generation_match:
                raise PreconditionFailed("Generation mismatch on delete")
            del self._objects[name]


class _FakeGcsClient:
    def __init__(self) -> None:
        self.buckets: dict[str, _FakeGcsBucket] = {}

    def bucket(self, name: str) -> _FakeGcsBucket:
        if name not in self.buckets:
            self.buckets[name] = _FakeGcsBucket(name)
        return self.buckets[name]

    def list_blobs(self, bucket_or_name: Any, *, prefix: str = "", **_: Any) -> list[_FakeGcsBlobSnapshot]:
        bkt = (
            bucket_or_name
            if isinstance(bucket_or_name, _FakeGcsBucket)
            else self.bucket(str(bucket_or_name))
        )
        with bkt._lock:
            return [
                _FakeGcsBlobSnapshot(bkt, k, gen, data)
                for k, (gen, data, _) in sorted(bkt._objects.items())
                if k.startswith(prefix)
            ]


@pytest.fixture
def pwa_env(monkeypatch: pytest.MonkeyPatch) -> InMemoryStorageBackend:
    monkeypatch.setenv("MAMA_ENV", "test")
    monkeypatch.setenv("MAMA_TEST_JWT_SECRET", TEST_JWT_SECRET)
    monkeypatch.setenv("WEB_CLIENT_ID", "1234567890-testwebclient.apps.googleusercontent.com")
    monkeypatch.setenv("MAMA_COOKIE_SECRET", "test-only-cookie-secret-placeholder-0001")
    monkeypatch.setenv("REQUIRE_TOTP_FOR_PAID_AI", "true")
    monkeypatch.delenv("MAMA_WEB_DIST_DIR", raising=False)

    backend = InMemoryStorageBackend()
    set_storage_for_tests(backend)
    reset_rate_limiter_for_tests()
    reset_metrics_for_tests()
    reset_crypto_cache_for_tests()
    reset_cookie_secret_for_tests()
    yield backend
    set_storage_for_tests(None)
    reset_cookie_secret_for_tests()


# ---------------------------------------------------------------------------
# 1. Durable GCS Atomic Storage Backend Tests
# ---------------------------------------------------------------------------


def test_gcs_atomic_backend_object_layout_cas_retries_and_cascades(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_client = _FakeGcsClient()
    bucket_name = "mama-state-gdp-event-hrtrj7"
    backend = GcsAtomicStorageBackend(bucket_name=bucket_name, client=fake_client, max_retries=8)
    bkt = fake_client.bucket(bucket_name)

    # Atomic create uses if_generation_match=0 and stores under collections/{col}/{id}.json
    val1 = backend.update_in_transaction(
        "families",
        "fam-gcs-1",
        lambda cur: ({"family_id": "fam-gcs-1", "counter": 1 if cur is None else cur["counter"] + 1}, "created"),
    )
    assert val1 == "created"
    assert bkt.last_if_generation_match[-1] == 0
    assert "collections/families/fam-gcs-1.json" in bkt._objects
    assert backend.get_family("fam-gcs-1") == {"family_id": "fam-gcs-1", "counter": 1}

    # Simulated 412 PreconditionFailed conflicts (3 transient conflicts -> succeeds within 8 retries)
    bkt.injected_412_remaining = 3
    val2 = backend.update_in_transaction(
        "families",
        "fam-gcs-1",
        lambda cur: ({**(cur or {}), "counter": int((cur or {})["counter"]) + 10}, "updated"),
    )
    assert val2 == "updated"
    assert backend.get_family("fam-gcs-1") == {"family_id": "fam-gcs-1", "counter": 11}
    assert bkt.last_if_generation_match[-1] is not None and bkt.last_if_generation_match[-1] > 0

    # Exceeding max_retries (9 consecutive 412s > 8 retries) surfaces PreconditionFailed
    bkt.injected_412_remaining = 9
    with pytest.raises(PreconditionFailed):
        backend.update_in_transaction(
            "families",
            "fam-gcs-1",
            lambda cur: (cur, None),
        )
    bkt.injected_412_remaining = 0

    # Multi-threaded optimistic-concurrency stress test: 12 threads incrementing same doc
    def _worker() -> None:
        backend.update_in_transaction(
            "families",
            "fam-gcs-1",
            lambda cur: ({**(cur or {}), "counter": int((cur or {})["counter"]) + 1}, None),
        )

    threads = [threading.Thread(target=_worker) for _ in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert backend.get_family("fam-gcs-1") == {"family_id": "fam-gcs-1", "counter": 23}

    # Returning None from updater deletes the document with generation precondition
    backend.put_doc("consents", "cns-temp", {"consent_id": "cns-temp", "family_id": "fam-gcs-1"})
    backend.update_in_transaction("consents", "cns-temp", lambda _cur: (None, "deleted"))
    assert backend.get_consent("cns-temp") is None

    # Cascade delete child & family (preserving unrelated family)
    backend.put_child("ch-1", {"child_id": "ch-1", "family_id": "fam-gcs-1"})
    backend.put_child("ch-2", {"child_id": "ch-2", "family_id": "fam-gcs-1"})
    backend.put_timer_ledger(
        "fam-gcs-1:ch-1:2026-12-19",
        {"family_id": "fam-gcs-1", "child_id": "ch-1", "date_ist": "2026-12-19"},
    )
    backend.put_global_state(
        "timer_lease:fam-gcs-1:ch-1:2026-12-19",
        {"family_id": "fam-gcs-1", "child_id": "ch-1", "active": True},
    )
    backend.put_totp_enrollment("fam-gcs-1", {"family_id": "fam-gcs-1", "status": "ACTIVE"})
    backend.put_global_state(
        "tokens_valid_after:fam-gcs-1",
        {"family_id": "fam-gcs-1", "tokens_valid_after": "2026-12-19T00:00:00Z"},
    )
    backend.put_family("fam-other", {"family_id": "fam-other"})

    child_counts = backend.delete_child_cascade("fam-gcs-1", "ch-1")
    assert child_counts["children"] == 1
    assert backend.get_child("ch-1") is None
    assert backend.get_child("ch-2") is not None
    assert backend.get_global_state("timer_lease:fam-gcs-1:ch-1:2026-12-19") is None

    fam_counts = backend.delete_family_cascade("fam-gcs-1")
    assert fam_counts["families"] == 1
    assert fam_counts["totp_enrollments"] == 1
    assert fam_counts["global_state"] >= 1
    assert backend.get_family("fam-gcs-1") is None
    assert backend.get_child("ch-2") is None
    assert backend.get_family("fam-other") is not None

    # Path traversal in doc_id rejected
    with pytest.raises(ValueError):
        backend.get_doc("families", "../escape")

    # Verify AppConfig default fallback strings target gdp-event-hrtrj7
    monkeypatch.delenv("GCP_PROJECT", raising=False)
    monkeypatch.delenv("MAMA_ASSETS_BUCKET", raising=False)
    monkeypatch.delenv("MAMA_STATE_BUCKET", raising=False)
    default_cfg = get_config()
    assert default_cfg.gcp_project == "gdp-event-hrtrj7"
    assert default_cfg.assets_bucket == "mama-assets-gdp-event-hrtrj7"
    assert default_cfg.state_bucket == "mama-state-gdp-event-hrtrj7"

    # Verify get_storage() wires STORAGE_BACKEND=gcs
    set_storage_for_tests(None)
    monkeypatch.setenv("STORAGE_BACKEND", "gcs")
    with patch("google.cloud.storage.Client", return_value=fake_client):
        resolved = get_storage(get_config())
        assert isinstance(resolved, GcsAtomicStorageBackend)
        assert resolved.bucket_name == bucket_name
    set_storage_for_tests(None)


# ---------------------------------------------------------------------------
# 2. __Host- Cookies, CSRF, Google Web Sign-In, TOTP Lock & Paid AI Gate
# ---------------------------------------------------------------------------


def _make_tiny_jpeg() -> str:
    img = Image.new("RGB", (32, 32), color=(120, 200, 140))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_https_host_cookies_csrf_espv2_coexistence_and_totp_gates(
    pwa_env: InMemoryStorageBackend,
) -> None:
    app = create_app("all")
    https_client = TestClient(app, base_url="https://mama.example.test")

    # Unauthenticated /v1/parent/auth/me returns authenticated=False even if ESPv2 injects SA Bearer
    me_init = https_client.get(
        "/v1/parent/auth/me",
        headers={"Authorization": "Bearer espv2-service-account-oidc-token"},
    )
    assert me_init.status_code == 200
    assert me_init.json() == {
        "authenticated": False,
        "family_id": None,
        "csrf_token": None,
        "totp_enrolled": False,
        "totp_elevated": False,
    }

    # Google Sign-In rejects unverified email
    with patch(
        "src.auth.router._verify_google_oidc_token",
        return_value={
            "iss": "https://accounts.google.com",
            "sub": "google-sub-unverified",
            "email": "unverified@example.com",
            "email_verified": False,
        },
    ):
        unverified = https_client.post(
            "/v1/parent/auth/google",
            json={"id_token": "mock-unverified-google-jwt"},
        )
        assert unverified.status_code == 401
        assert unverified.json()["detail"]["code"] == "EMAIL_NOT_VERIFIED"

    # Google Sign-In succeeds over HTTPS -> sets __Host-mama_session (HttpOnly; Secure; SameSite=strict; Path=/)
    with patch(
        "src.auth.router._verify_google_oidc_token",
        return_value={
            "iss": "https://accounts.google.com",
            "sub": "fam-google-01",
            "email": "priya.parent@example.com",
            "email_verified": True,
        },
    ) as mock_verify:
        login = https_client.post(
            "/v1/parent/auth/google",
            json={"id_token": "mock-valid-google-jwt"},
        )
        mock_verify.assert_called_once_with(
            "mock-valid-google-jwt",
            audience="1234567890-testwebclient.apps.googleusercontent.com",
        )

    assert login.status_code == 200
    login_body = login.json()
    assert login_body["authenticated"] is True
    assert login_body["family_id"] == "fam-google-01"
    assert login_body["totp_enrolled"] is False
    assert login_body["totp_elevated"] is False
    csrf_token = login_body["csrf_token"]
    assert isinstance(csrf_token, str) and len(csrf_token) >= 32
    # Raw cookie value / JWT must NEVER be returned in JSON body
    assert HOST_SESSION_COOKIE in https_client.cookies
    assert https_client.cookies.get(HOST_SESSION_COOKIE) not in str(login_body)

    raw_set_cookie = "\n".join(login.headers.get_list("set-cookie"))
    assert f"{HOST_SESSION_COOKIE}=" in raw_set_cookie
    assert "HttpOnly" in raw_set_cookie
    assert "Secure" in raw_set_cookie
    assert "Path=/" in raw_set_cookie
    assert "SameSite=strict" in raw_set_cookie
    assert "Domain=" not in raw_set_cookie

    # Cookie-authed mutating POST without X-Mama-CSRF -> 403 CSRF_TOKEN_INVALID
    no_csrf = https_client.post(
        "/v1/parent/consent",
        json={"vpc_method": "totp", "allow_real_name": True},
    )
    assert no_csrf.status_code == 403
    assert no_csrf.json()["detail"]["code"] == "CSRF_TOKEN_INVALID"

    # Cookie-authed mutating POST with Sec-Fetch-Site: cross-site -> 403 CSRF_FORBIDDEN
    cross_site = https_client.post(
        "/v1/parent/consent",
        headers={"X-Mama-CSRF": csrf_token, "Sec-Fetch-Site": "cross-site"},
        json={"vpc_method": "totp", "allow_real_name": True},
    )
    assert cross_site.status_code == 403
    assert cross_site.json()["detail"]["code"] == "CSRF_FORBIDDEN"

    # ESPv2 injected Authorization header MUST NOT shadow __Host-mama_session or bypass CSRF!
    espv2_no_csrf = https_client.post(
        "/v1/parent/consent",
        headers={"Authorization": "Bearer espv2-gateway-sa-oidc"},
        json={"vpc_method": "totp", "allow_real_name": True},
    )
    assert espv2_no_csrf.status_code == 403
    assert espv2_no_csrf.json()["detail"]["code"] == "CSRF_TOKEN_INVALID"

    # With valid X-Mama-CSRF + Sec-Fetch-Site: same-origin (+ ESPv2 Authorization) -> 200 OK!
    csrf_headers = {
        "X-Mama-CSRF": csrf_token,
        "Sec-Fetch-Site": "same-origin",
        "Authorization": "Bearer espv2-gateway-sa-oidc",
    }
    consent_ok = https_client.post(
        "/v1/parent/consent",
        headers=csrf_headers,
        json={
            "vpc_method": "google_authenticator_totp",
            "allow_real_name": True,
            "allow_book_uploads": True,
            "allow_live_voice": True,
        },
    )
    assert consent_ok.status_code == 200

    # Paid AI routes MUST reject before TOTP enrollment is ACTIVE!
    blocked_book = https_client.post(
        "/v1/books/ingest",
        headers=csrf_headers,
        json={
            "declared_mime": "image/jpeg",
            "content_base64": _make_tiny_jpeg(),
            "raw_text": "Two bright yellow mangoes.",
        },
    )
    assert blocked_book.status_code == 403
    assert blocked_book.json()["detail"]["code"] == "TOTP_ENROLLMENT_REQUIRED"

    blocked_upload_url = https_client.post(
        "/v1/books/upload-url",
        headers=csrf_headers,
        json={"mime_type": "image/jpeg", "byte_size": 512, "page_count": 1},
    )
    assert blocked_upload_url.status_code == 403
    assert blocked_upload_url.json()["detail"]["code"] == "TOTP_ENROLLMENT_REQUIRED"

    # Enroll TOTP (status=PENDING -> paid AI still blocked until verified!)
    enroll = https_client.post("/v1/parent/totp/enroll", headers=csrf_headers)
    assert enroll.status_code == 200
    setup_key = enroll.json()["setup_key"]
    backup_codes = enroll.json()["backup_codes"]

    still_pending_book = https_client.post(
        "/v1/books/upload-url",
        headers=csrf_headers,
        json={"mime_type": "image/jpeg", "byte_size": 512, "page_count": 1},
    )
    assert still_pending_book.status_code == 403

    # Verify TOTP -> status=ACTIVE & sets 15m __Host-mama_elevated HttpOnly cookie!
    code = generate_totp_code(setup_key)
    verify = https_client.post(
        "/v1/parent/totp/verify",
        headers=csrf_headers,
        json={"code": code},
    )
    assert verify.status_code == 200
    assert HOST_ELEVATED_COOKIE in https_client.cookies
    elev_cookie_hdr = "\n".join(verify.headers.get_list("set-cookie"))
    assert f"{HOST_ELEVATED_COOKIE}=" in elev_cookie_hdr
    assert "Max-Age=900" in elev_cookie_hdr

    # /v1/parent/auth/me now reports totp_enrolled=True, totp_elevated=True
    me_active = https_client.get("/v1/parent/auth/me")
    assert me_active.status_code == 200
    assert me_active.json()["totp_enrolled"] is True
    assert me_active.json()["totp_elevated"] is True

    # Re-enrolling while ACTIVE is strictly blocked with 409 TOTP_ALREADY_ACTIVE!
    reenroll_blocked = https_client.post("/v1/parent/totp/enroll", headers=csrf_headers)
    assert reenroll_blocked.status_code == 409
    assert reenroll_blocked.json()["detail"]["code"] == "TOTP_ALREADY_ACTIVE"

    # Paid AI route (/v1/books/ingest) now succeeds without needing X-Family-Id header!
    ok_book = https_client.post(
        "/v1/books/ingest",
        headers=csrf_headers,
        json={
            "declared_mime": "image/jpeg",
            "content_base64": _make_tiny_jpeg(),
            "raw_text": "Three happy mangoes under the banyan tree.",
        },
    )
    assert ok_book.status_code == 200

    # Elevated route (/v1/parent/children) succeeds with __Host-mama_elevated cookie,
    # and fails if __Host-mama_elevated cookie is missing/tampered!
    child_ok = https_client.post(
        "/v1/parent/children",
        headers=csrf_headers,
        json={"display_name": "Kavya", "age_years": 5},
    )
    assert child_ok.status_code == 201

    saved_elevated = https_client.cookies.get(HOST_ELEVATED_COOKIE)
    https_client.cookies.delete(HOST_ELEVATED_COOKIE)
    child_no_elev_cookie = https_client.post(
        "/v1/parent/children",
        headers=csrf_headers,
        json={"display_name": "Rohan", "age_years": 4},
    )
    assert child_no_elev_cookie.status_code == 403
    assert child_no_elev_cookie.json()["detail"]["code"] == "TOTP_ELEVATION_REQUIRED"
    assert saved_elevated is not None
    https_client.cookies.set(HOST_ELEVATED_COOKIE, saved_elevated)

    # Recovery via backup code rotates TOTP back to PENDING and clears elevation
    rec = https_client.post(
        "/v1/parent/totp/recover",
        headers=csrf_headers,
        json={"backup_code": backup_codes[0]},
    )
    assert rec.status_code == 200
    assert rec.json()["status"] == "PENDING"

    # Logout clears both cookies and revokes session
    out = https_client.post("/v1/parent/auth/logout", headers=csrf_headers)
    assert out.status_code == 200
    assert out.json()["authenticated"] is False
    me_after = https_client.get("/v1/parent/auth/me")
    assert me_after.json()["authenticated"] is False


def test_http_localhost_cookie_fallback_and_https_cookie_tossing_guard(
    pwa_env: InMemoryStorageBackend,
) -> None:
    app = create_app("all")
    http_client = TestClient(app, base_url="http://localhost:8099")

    test_jwt = create_test_parent_token(family_id="fam-http-dev", email="dev@example.com")
    resp = http_client.post("/v1/parent/auth/google", json={"id_token": test_jwt})
    assert resp.status_code == 200
    assert DEV_SESSION_COOKIE in http_client.cookies
    dev_cookie_val = http_client.cookies.get(DEV_SESSION_COOKIE)
    assert dev_cookie_val is not None

    # Plain HTTP localhost accepts mama_session
    assert http_client.get("/v1/parent/auth/me").json()["authenticated"] is True

    # Over HTTPS, plain mama_session (without __Host- prefix) MUST be ignored (anti-cookie-tossing)
    https_client = TestClient(app, base_url="https://mama.sslip.io")
    https_client.cookies.set(DEV_SESSION_COOKIE, dev_cookie_val)
    tossed = https_client.get("/v1/parent/auth/me")
    assert tossed.status_code == 200
    assert tossed.json()["authenticated"] is False


# ---------------------------------------------------------------------------
# 3. Single-Use Constrained gemini-4-live Token Window (uses=1, 60s handshake)
# ---------------------------------------------------------------------------


def test_live4_single_use_and_60s_handshake_constraints(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "SYNTHETIC_TEST_LIVE_KEY")
    monkeypatch.setenv("ENABLE_LIVE_AI", "true")

    captured_configs: list[Any] = []
    fake_client = MagicMock()

    def _capture_create(*, config: Any) -> Any:
        captured_configs.append(config)
        return types.SimpleNamespace(name="auth_tokens/single-use-live4-tok")

    fake_client.auth_tokens.create.side_effect = _capture_create

    child = ChildProfileV1(
        child_id="ch-voice-1",
        family_id="fam-voice-1",
        display_name="Vihaan",
        age_years=5,
        preferred_languages=[LanguageTag.HINGLISH],
        cap_minutes=15,
    )
    scene = PackScene(
        scene_id="sc-v1",
        module=ModuleId.PHONICS_ECHO,
        interaction=InteractionType.VOICE_TURN,
        mama_prompt="Namaste! Can you say mango?",
        mama_prompt_template="Namaste {{CHILD_NAME}}! Can you say mango?",
        max_sec=90,
        interaction_spec=VoiceTurnSpec(prompt_key="mango_v1"),
    )

    with patch("google.genai.Client", return_value=fake_client):
        mgr = LiveVoiceSessionManager()
        desc = mgr.mint_live_session(
            child,
            scene,
            consent_allow_live_voice=True,
            timer_remaining_sec=420,
            lock_state=LockState.ACTIVE,
            quota_allows=True,
            circuit_breaker_open=False,
            config=AppConfig(),
        )

    assert desc["mode"] == "LIVE_4_CONSTRAINED"
    assert desc["uses"] == 1
    assert desc["handshake_expire_sec"] == 60
    assert desc["expire_in_sec"] == 300
    assert desc["auth_token"] == "auth_tokens/single-use-live4-tok"
    assert desc["ephemeral_token"] == "auth_tokens/single-use-live4-tok"

    assert len(captured_configs) == 1
    token_cfg = captured_configs[0]
    assert token_cfg.uses == 1
    raw_exp = token_cfg.expire_time
    raw_hs = token_cfg.new_session_expire_time
    exp_dt = (
        raw_exp
        if isinstance(raw_exp, datetime)
        else datetime.fromisoformat(str(raw_exp).replace("Z", "+00:00"))
    )
    hs_dt = (
        raw_hs
        if isinstance(raw_hs, datetime)
        else datetime.fromisoformat(str(raw_hs).replace("Z", "+00:00"))
    )
    # Session TTL is 300s while handshake expiry is 60s (delta = 240s)
    assert 238 <= (exp_dt - hs_dt).total_seconds() <= 242


# ---------------------------------------------------------------------------
# 4. 20-Second Server-Authoritative Timer Lease (Anti-Refresh F5 Reconciliation)
# ---------------------------------------------------------------------------


def test_20s_timer_lease_reconciles_f5_refresh_and_caps_stale_lease(
    pwa_env: InMemoryStorageBackend,
) -> None:
    fam, ch = "fam-lease", "ch-lease"
    pwa_env.put_child(ch, {"child_id": ch, "family_id": fam, "cap_minutes": 15})
    t0 = datetime(2026, 12, 19, 10, 0, 0, tzinfo=timezone.utc)

    # 1. Start playing on boot-1 at t0 -> opens 20s lease [t0, t0+20s]
    l0 = apply_heartbeat(
        pwa_env, fam, ch, boot_id="boot-1", monotonic_ms=0, paused=False, now_utc=t0
    )
    assert l0.consumed_sec == 0
    lease0 = get_timer_lease(pwa_env, fam, ch, date_ist=l0.date_ist)
    assert lease0 is not None
    assert lease0["active"] is True
    assert lease0["lease_started_utc"] == "2026-12-19T10:00:00Z"
    assert lease0["lease_until_utc"] == "2026-12-19T10:00:20Z"

    # 2. Child hits F5 browser refresh 14s later (boot-2, monotonic_ms=0)!
    # Elapsed 14s MUST be reconciled into consumed_sec instead of lost!
    t1 = t0 + timedelta(seconds=14)
    l1 = apply_heartbeat(
        pwa_env, fam, ch, boot_id="boot-2", monotonic_ms=0, paused=False, now_utc=t1
    )
    assert l1.consumed_sec == 14
    assert l1.boot_id == "boot-2"

    # 3. Child closes tab at t1 and reopens 2 hours later (boot-3, monotonic_ms=0):
    # Reconciliation MUST be capped at TIMER_LEASE_DURATION_SEC (20s), never 7200s!
    t2 = t1 + timedelta(hours=2)
    l2 = apply_heartbeat(
        pwa_env, fam, ch, boot_id="boot-3", monotonic_ms=0, paused=False, now_utc=t2
    )
    assert l2.consumed_sec == 14 + TIMER_LEASE_DURATION_SEC == 34

    # 4. Pausing marks lease inactive -> refreshing 15s later adds 0s!
    t3 = t2 + timedelta(seconds=5)
    set_paused(pwa_env, fam, ch, paused=True, now_utc=t3)
    lease_paused = pwa_env.get_global_state(lease_state_key(fam, ch, l2.date_ist))
    assert lease_paused is not None and lease_paused["active"] is False

    t4 = t3 + timedelta(seconds=15)
    l4 = apply_heartbeat(
        pwa_env, fam, ch, boot_id="boot-4", monotonic_ms=0, paused=False, now_utc=t4
    )
    assert l4.consumed_sec == 34


# ---------------------------------------------------------------------------
# 5. Security Headers, Cache-Control, Client Config, Static PWA & Secret Scanner
# ---------------------------------------------------------------------------


def test_security_headers_public_config_catalog_and_static_pwa_serving(
    pwa_env: InMemoryStorageBackend,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    # Build synthetic web/dist tree to verify static PWA & SPA fallback routes
    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "icons").mkdir(parents=True)
    (dist_dir / "index.html").write_text("<!doctype html><title>Mama PWA</title>", encoding="utf-8")
    (dist_dir / "assets" / "app-1234.js").write_text("console.log('mama');", encoding="utf-8")
    (dist_dir / "icons" / "mama-192.svg").write_text("<svg></svg>", encoding="utf-8")
    (dist_dir / "manifest.webmanifest").write_text('{"name":"Mama"}', encoding="utf-8")
    (dist_dir / "sw.js").write_text("self.addEventListener('fetch', () => {});", encoding="utf-8")
    monkeypatch.setenv("MAMA_WEB_DIST_DIR", str(dist_dir))

    app = create_app("all")
    https_client = TestClient(app, base_url="https://mama.example.test")

    # 1. Public client-config + strict security headers + Cache-Control: no-store + HSTS
    cfg_resp = https_client.get("/v1/public/client-config")
    assert cfg_resp.status_code == 200
    cfg_json = cfg_resp.json()
    assert cfg_json["app_version"] == "1.1.0"
    assert cfg_json["google_web_client_id"] == "1234567890-testwebclient.apps.googleusercontent.com"
    assert len(cfg_json["supported_languages"]) == 9
    assert len(cfg_json["modules"]) == 8

    assert cfg_resp.headers["X-Content-Type-Options"] == "nosniff"
    assert cfg_resp.headers["X-Frame-Options"] == "DENY"
    assert cfg_resp.headers["Referrer-Policy"] == "no-referrer"
    assert cfg_resp.headers["Permissions-Policy"] == PERMISSIONS_POLICY
    assert cfg_resp.headers["Content-Security-Policy"] == CONTENT_SECURITY_POLICY
    assert cfg_resp.headers["Strict-Transport-Security"] == HSTS_VALUE
    assert cfg_resp.headers["Cache-Control"] == "no-store"

    # /internal/* and /a2a/* responses also enforce Cache-Control: no-store
    int_resp = https_client.get("/internal/builder/metrics")
    assert int_resp.status_code == 401
    assert int_resp.headers["Cache-Control"] == "no-store"

    # Plain HTTP omits HSTS while keeping CSP & nosniff
    http_client = TestClient(app, base_url="http://127.0.0.1:8099")
    hz = http_client.get("/healthz")
    assert "Strict-Transport-Security" not in hz.headers
    assert hz.headers["Content-Security-Policy"] == CONTENT_SECURITY_POLICY

    # 2. Evergreen catalog static serving + gzip stream + strict traversal guard
    cat_manifest = https_client.get("/catalog/evergreen_v1/manifest.json")
    assert cat_manifest.status_code == 200
    assert cat_manifest.json()["pack_count"] == 540

    cat_gz = https_client.get("/catalog/evergreen_v1/packs_540.jsonl.gz")
    assert cat_gz.status_code == 200
    assert "content-encoding" not in {k.lower() for k in cat_gz.headers.keys()}
    decompressed_lines = gzip.decompress(cat_gz.content).decode("utf-8").strip().splitlines()
    assert len(decompressed_lines) == 540

    for attack in (
        "/catalog/evergreen_v1/%2e%2e/%2e%2e/pyproject.toml",
        "/catalog/evergreen_v1/sprites/%2e%2e/%2e%2e/pyproject.toml",
        "/catalog/evergreen_v1/..%5cpyproject.toml",
        "/assets/%2e%2e/index.html",
    ):
        trav = https_client.get(attack)
        assert trav.status_code in {400, 403, 404}
        assert "[project]" not in trav.text

    # 3. Static PWA routes & SPA fallback
    root_html = https_client.get("/")
    assert root_html.status_code == 200
    assert "Mama PWA" in root_html.text

    js_asset = https_client.get("/assets/app-1234.js")
    assert js_asset.status_code == 200
    assert "javascript" in js_asset.headers["content-type"]
    assert "immutable" in js_asset.headers["Cache-Control"]

    manifest_resp = https_client.get("/manifest.webmanifest")
    assert manifest_resp.status_code == 200
    assert "manifest+json" in manifest_resp.headers["content-type"]

    sw_resp = https_client.get("/sw.js")
    assert sw_resp.status_code == 200
    assert sw_resp.headers["Service-Worker-Allowed"] == "/"

    icon_resp = https_client.get("/icons/mama-192.svg")
    assert icon_resp.status_code == 200
    assert "svg" in icon_resp.headers["content-type"]

    # Non-API route falls back to SPA index.html
    spa_route = https_client.get("/parent/console")
    assert spa_route.status_code == 200
    assert "Mama PWA" in spa_route.text

    # Unknown API routes & missing asset files MUST return 404 (never index.html!)
    api_404 = https_client.get("/v1/does-not-exist")
    assert api_404.status_code == 404
    assert "Mama PWA" not in api_404.text

    missing_chunk = https_client.get("/assets/missing-chunk.js")
    assert missing_chunk.status_code == 404
    assert "Mama PWA" not in missing_chunk.text


def test_secret_scanner_ignores_dist_and_blocks_vite_secret_env(tmp_path: Path) -> None:
    # 1. High-entropy bundle inside web/dist/ is ignored because "dist" is in IGNORED_DIRS
    dist_bundle = tmp_path / "web" / "dist"
    dist_bundle.mkdir(parents=True)
    fake_secret = "".join(["AI", "za", "Sy", "B" * 33])
    (dist_bundle / "bundle.js").write_text(f"const x = {fake_secret!r};\n", encoding="utf-8")

    clean_res = subprocess.run(
        [sys.executable, str(SCANNER_PATH), "--all", "--root", str(tmp_path)],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert clean_res.returncode == 0, f"dist/ should be ignored:\n{clean_res.stdout}"

    # 2. Any VITE_*(SECRET|KEY|TOKEN|PASSWORD) assignment in web/ triggers POLICY-VITE-SECRET-ENV
    web_src = tmp_path / "web" / "src"
    web_src.mkdir(parents=True)
    (web_src / "badConfig.ts").write_text(
        "export const VITE_GEMINI_API_KEY = 'placeholder';\n"
        "export const VITE_CLIENT_ID = 'public-client-id';\n",
        encoding="utf-8",
    )

    bad_res = subprocess.run(
        [sys.executable, str(SCANNER_PATH), "--all", "--root", str(tmp_path)],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert bad_res.returncode == 1
    assert "web/src/badConfig.ts:1 POLICY-VITE-SECRET-ENV" in bad_res.stdout
    assert "badConfig.ts:2" not in bad_res.stdout
