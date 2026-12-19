"""End-to-end integration test across all Mama Educator phases."""

from __future__ import annotations

import base64
import io
import json
import logging
import time
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from src.auth.dependencies import create_test_parent_token
from src.auth.totp import generate_totp_code
from src.contracts.models import ModuleId, Verdict
from src.main import create_app
from src.observability import PiiRedactingJsonFormatter
from src.quotas.metrics import reset_metrics_for_tests
from src.quotas.rate_limiter import reset_rate_limiter_for_tests
from src.storage.repository import InMemoryStorageBackend, set_storage_for_tests


@pytest.fixture()
def e2e_env(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("MAMA_ENV", "test")
    monkeypatch.setenv("MAMA_TEST_JWT_SECRET", "e2e-test-jwt-secret-key-not-real")
    monkeypatch.setenv("BUILDER_ALLOWED_PRINCIPALS", "builder@example.test")
    monkeypatch.setenv("X_TEST_BUILDER_SECRET", "e2e-test-builder-secret-not-real")
    monkeypatch.setenv("REQUIRE_INTERNAL_OIDC", "false")
    reset_metrics_for_tests()
    reset_rate_limiter_for_tests()
    set_storage_for_tests(InMemoryStorageBackend())
    return TestClient(create_app("all"))


def _make_jpeg_with_gps_exif() -> bytes:
    img = Image.new("RGB", (64, 48), color=(255, 180, 60))
    exif = Image.Exif()
    exif[271] = "TestCamera"
    exif[272] = "UnitModel"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def test_full_mama_e2e_lifecycle(e2e_env: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    client = e2e_env
    # 1. Healthz + W3C traceparent
    hz = client.get(
        "/healthz",
        headers={"traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"},
    )
    assert hz.status_code == 200
    assert hz.json()["status"] == "ok"

    # 2. Evergreen 540-pack catalog reachable
    manifest = client.get("/v1/evergreen/manifest")
    assert manifest.status_code == 200
    assert manifest.json()["pack_count"] == 540
    assert manifest.json()["scene_count"] == 3240

    # 3. Parent Auth + Two-Plane IAM Isolation
    parent_token = create_test_parent_token(family_id="fam-e2e-01", email="parent@example.test")
    p_headers = {"Authorization": f"Bearer {parent_token}", "X-Family-Id": "fam-e2e-01"}

    # Parent token must be rejected on Builder Plane A
    denied = client.get("/internal/builder/metrics", headers=p_headers)
    assert denied.status_code == 403

    # 4. Google Authenticator TOTP Enroll -> Verify -> Replay Block
    enroll = client.post("/v1/parent/totp/enroll", headers=p_headers)
    assert enroll.status_code == 200
    enroll_body = enroll.json()
    assert enroll_body["otpauth_uri"].startswith("otpauth://totp/")
    assert len(enroll_body["backup_codes"]) == 8

    now_ts = int(time.time())
    code = generate_totp_code(enroll_body["setup_key"], timestamp=now_ts)
    verify_ok = client.post("/v1/parent/totp/verify", headers=p_headers, json={"code": code})
    assert verify_ok.status_code == 200
    assert verify_ok.json()["totp_elevated_until"]

    # Same-step replay MUST fail
    verify_replay = client.post("/v1/parent/totp/verify", headers=p_headers, json={"code": code})
    assert verify_replay.status_code in {401, 403}

    # 5. DPDP Verifiable Parental Consent
    vpc = client.post(
        "/v1/parent/consent",
        headers=p_headers,
        json={
            "vpc_method": "google_authenticator_totp",
            "allow_real_name": True,
            "allow_book_uploads": True,
            "allow_live_voice": True,
        },
    )
    assert vpc.status_code == 200

    # 6. Create 2 sibling profiles (real names, different ages & code-mix languages)
    child1_name = "AaravSecretName"
    child2_name = "MeeraSecretName"
    c1 = client.post(
        "/v1/parent/children",
        headers=p_headers,
        json={
            "display_name": child1_name,
            "age_years": 4,
            "preferred_languages": ["hinglish", "hi-IN"],
            "cap_minutes": 15,
            "enabled_modules": [m.value for m in ModuleId],
        },
    )
    assert c1.status_code == 201
    child1_id = c1.json()["child_id"]

    c2 = client.post(
        "/v1/parent/children",
        headers=p_headers,
        json={
            "display_name": child2_name,
            "age_years": 6,
            "preferred_languages": ["mr-IN", "tinglish"],
            "cap_minutes": 20,
            "enabled_modules": [m.value for m in ModuleId],
        },
    )
    assert c2.status_code == 201
    child2_id = c2.json()["child_id"]

    # 7. Hydrated Evergreen pack injects real name in memory only
    hydrated = client.get(f"/v1/evergreen/child/{child1_id}/today", headers=p_headers)
    assert hydrated.status_code == 200
    assert hydrated.json()["age_years"] == 4
    assert any(child1_name in sc["mama_prompt"] for sc in hydrated.json()["scenes"])

    # 8. EXIF-stripped book ingest -> ConceptCardV1
    jpeg_b64 = base64.b64encode(_make_jpeg_with_gps_exif()).decode("ascii")
    ingest = client.post(
        "/v1/books/ingest",
        headers=p_headers,
        json={
            "declared_mime": "image/jpeg",
            "content_base64": jpeg_b64,
            "raw_text": "One bright yellow mango sits under a green banyan tree near three clay pots.",
            "title_label": "Mandi Story",
        },
    )
    assert ingest.status_code == 200
    assert ingest.json()["job"]["exif_stripped"] is True
    card = ingest.json()["concept_card"]

    # 9. Worker pack planner + A2A Parent Gate
    planned = client.post(
        "/internal/worker/plan-pack",
        json={
            "child": c2.json(),
            "concept_cards": [card],
            "date_ist": "2026-12-19",
        },
    )
    assert planned.status_code == 200
    assert planned.json()["gate_result"]["pack_verdict"]["verdict"] in {
        Verdict.APPROVED.value,
        Verdict.QUARANTINED.value,
    }

    # 10. Live 4 Voice token mint (constrained ZDR setup)
    sample_scene = hydrated.json()["scenes"][0]
    voice = client.post(
        "/v1/voice/live-token",
        headers=p_headers,
        json={
            "family_id": "fam-e2e-01",
            "child_id": child1_id,
            "scene": sample_scene,
            "thinking_level": "MINIMAL",
        },
    )
    assert voice.status_code == 200
    assert voice.json()["mode"] in {"LIVE_4_CONSTRAINED", "OFFLINE_TTS_FALLBACK"}
    if voice.json()["mode"] == "LIVE_4_CONSTRAINED":
        assert "BidiGenerateContentConstrained" in voice.json()["ws_url"]
        assert "session_resumption" not in json.dumps(voice.json()["setup"])

    # 11. Per-child Timer baseline -> soft-wrap & hard lock
    hb0 = client.post(
        "/v1/timer/heartbeat",
        headers=p_headers,
        json={"child_id": child1_id, "boot_id": "b1", "monotonic_ms": 10_000},
    )
    assert hb0.status_code == 200
    assert hb0.json()["lock_state"] == "ACTIVE"

    hb1 = client.post(
        "/v1/timer/heartbeat",
        headers=p_headers,
        json={"child_id": child1_id, "boot_id": "b1", "monotonic_ms": 810_000},
    )
    assert hb1.status_code == 200
    assert hb1.json()["lock_state"] == "SOFT_WRAP"

    hb2 = client.post(
        "/v1/timer/heartbeat",
        headers=p_headers,
        json={"child_id": child1_id, "boot_id": "b1", "monotonic_ms": 960_000},
    )
    assert hb2.status_code == 200
    assert hb2.json()["lock_state"] == "LOCKED"

    # Sibling timer remains unaffected (multi-child isolation)
    c2_timer = client.get(f"/v1/timer/{child2_id}", headers=p_headers)
    assert c2_timer.status_code == 200
    assert c2_timer.json()["lock_state"] == "ACTIVE"

    # 12. Verify PII-redacting JSON formatter never leaks real child names
    formatter = PiiRedactingJsonFormatter()
    rec = logging.LogRecord("mama", logging.INFO, "", 0, "profile_event", (), None)
    rec.structured = {"display_name": child1_name, "family_id": "fam-e2e-01"}  # type: ignore[attr-defined]
    rendered = formatter.format(rec)
    assert child1_name not in rendered
    assert "[REDACTED]" in rendered

    # 13. Cascading DPDP account delete
    wipe = client.delete("/v1/parent/account", headers=p_headers)
    assert wipe.status_code == 200
    assert wipe.json()["deleted"] is True

    # Ensure no test names leaked into captured log messages
    for record in caplog.records:
        msg = record.getMessage()
        assert child1_name not in msg
        assert child2_name not in msg
