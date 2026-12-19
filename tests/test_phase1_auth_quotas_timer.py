"""Comprehensive Phase 1 tests: Two-Plane IAM, TOTP, quotas, profiles, timer, DPDP delete."""

from __future__ import annotations

import base64
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from cryptography.exceptions import InvalidTag
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from src.auth.builder_router import router as builder_router
from src.auth.dependencies import create_test_parent_token
from src.auth.router import router as parent_router
from src.auth.totp import (
    generate_base32_secret,
    generate_totp_code,
    hash_backup_code,
    verify_backup_code,
    verify_totp_code,
)
from src.contracts.models import LockState, ParentAuthSessionV1, PlanTier
from src.observability import PiiRedactingJsonFormatter
from src.profiles.router import router as profiles_router
from src.quotas.metrics import get_metrics_snapshot, reset_metrics_for_tests
from src.quotas.quota_service import (
    check_and_consume_quota,
    get_ai_budget_state,
    is_circuit_open,
    record_ai_spend,
    set_ai_budget_ceiling,
)
from src.quotas.rate_limiter import (
    check_rate_limit,
    get_rate_limiter,
    reset_rate_limiter_for_tests,
)
from src.quotas.telemetry import emit_telemetry
from src.storage.crypto import decrypt_pii, encrypt_pii, reset_crypto_cache_for_tests
from src.storage.repository import InMemoryStorageBackend, set_storage_for_tests
from src.timer.router import router as timer_router
from src.timer.service import apply_heartbeat, apply_override, compute_lock_state

TEST_JWT_SECRET = "test-only-hs256-jwt-secret-value-0001"
TEST_BUILDER_SECRET = "test-only-builder-secret-value-0001"
BUILDER_EMAIL = "builder@geminisprints26pnq-4819.iam.gserviceaccount.com"


def _build_test_app() -> FastAPI:
    app = FastAPI(title="Mama Phase 1 Test API")
    app.include_router(parent_router)
    app.include_router(profiles_router)
    app.include_router(builder_router)
    app.include_router(timer_router)
    return app


def _parent_headers(
    family_id: str,
    *,
    session_id: str = "sess-1",
    email: str = "parent@example.com",
    issued_at: int | None = None,
    extra: dict[str, str] | None = None,
) -> dict[str, str]:
    token = create_test_parent_token(
        family_id=family_id,
        email=email,
        session_id=session_id,
        issued_at=issued_at,
    )
    headers = {"Authorization": f"Bearer {token}"}
    if extra:
        headers.update(extra)
    return headers


def _builder_headers(email: str = BUILDER_EMAIL) -> dict[str, str]:
    return {
        "X-Test-Builder-Principal": email,
        "X-Test-Builder-Secret": TEST_BUILDER_SECRET,
    }


@pytest.fixture
def env_setup(monkeypatch: pytest.MonkeyPatch) -> InMemoryStorageBackend:
    monkeypatch.setenv("MAMA_ENV", "test")
    monkeypatch.setenv("MAMA_TEST_JWT_SECRET", TEST_JWT_SECRET)
    monkeypatch.setenv("MAMA_TEST_BUILDER_SECRET", TEST_BUILDER_SECRET)
    monkeypatch.setenv("BUILDER_ALLOWED_PRINCIPALS", BUILDER_EMAIL)
    monkeypatch.setenv("DAILY_AI_SPEND_CEILING_MICROS", "1000")
    monkeypatch.delenv("MAMA_PII_KEY_B64", raising=False)

    backend = InMemoryStorageBackend()
    set_storage_for_tests(backend)
    reset_rate_limiter_for_tests()
    reset_metrics_for_tests()
    reset_crypto_cache_for_tests()
    yield backend
    set_storage_for_tests(None)


@pytest.fixture
def client(env_setup: InMemoryStorageBackend) -> TestClient:
    return TestClient(_build_test_app())


def _enroll_and_elevate(
    client: TestClient,
    family_id: str,
    *,
    session_id: str = "sess-1",
    email: str = "parent@example.com",
) -> dict[str, Any]:
    headers = _parent_headers(family_id, session_id=session_id, email=email)
    enroll_resp = client.post("/v1/parent/totp/enroll", headers=headers)
    assert enroll_resp.status_code == 200
    enroll_data = enroll_resp.json()
    code = generate_totp_code(enroll_data["setup_key"])
    verify_resp = client.post(
        "/v1/parent/totp/verify",
        headers=headers,
        json={"code": code},
    )
    assert verify_resp.status_code == 200
    return enroll_data


def _record_vpc(
    client: TestClient,
    family_id: str,
    *,
    allow_real_name: bool = True,
    session_id: str = "sess-1",
) -> None:
    resp = client.post(
        "/v1/parent/consent",
        headers=_parent_headers(family_id, session_id=session_id),
        json={
            "vpc_method": "google_play_billing_micro",
            "allow_real_name": allow_real_name,
            "allow_book_uploads": True,
            "allow_live_voice": True,
        },
    )
    assert resp.status_code == 200


# ---------------------------------------------------------------------------
# Crypto & Observability Guards
# ---------------------------------------------------------------------------


def test_aes_gcm_roundtrip_aad_binding_and_env_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MAMA_ENV", "test")
    custom_key = base64.b64encode(os.urandom(32)).decode("ascii")
    monkeypatch.setenv("MAMA_PII_KEY_B64", custom_key)

    ct = encrypt_pii("Aarav", aad="child:fam-1:ch-1")
    assert "Aarav" not in ct
    assert decrypt_pii(ct, aad="child:fam-1:ch-1") == "Aarav"

    with pytest.raises(InvalidTag):
        decrypt_pii(ct, aad="child:fam-1:ch-2")


def test_crypto_ephemeral_warning_does_not_leak_key(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogRecord | Any
) -> None:
    monkeypatch.setenv("MAMA_ENV", "prod")
    monkeypatch.delenv("MAMA_PII_KEY_B64", raising=False)
    reset_crypto_cache_for_tests()

    with caplog.at_level(logging.WARNING, logger="mama.storage.crypto"):
        ct = encrypt_pii("secret-val", aad="aad-1")
    assert decrypt_pii(ct, aad="aad-1") == "secret-val"
    assert any("pii_key_ephemeral_fallback" in rec.message for rec in caplog.records)
    assert "secret-val" not in caplog.text


# ---------------------------------------------------------------------------
# Two-Plane IAM Separation
# ---------------------------------------------------------------------------


def test_two_plane_iam_rejects_parent_token_on_builder_routes(
    client: TestClient,
) -> None:
    parent_hdr = _parent_headers("fam-100")

    # Parent token rejected with 403 on every Plane A builder route
    assert client.get("/internal/builder/metrics", headers=parent_hdr).status_code == 403
    assert (
        client.post(
            "/internal/builder/families/fam-100/status",
            headers=parent_hdr,
            json={"status": "SUSPENDED"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/internal/builder/ai-budget",
            headers=parent_hdr,
            json={"daily_ai_spend_ceiling_micros": 999999},
        ).status_code
        == 403
    )

    # Missing token returns 401
    assert client.get("/internal/builder/metrics").status_code == 401

    # Wrong test builder secret returns 403
    bad_builder = {
        "X-Test-Builder-Principal": BUILDER_EMAIL,
        "X-Test-Builder-Secret": "wrong-secret",
    }
    assert client.get("/internal/builder/metrics", headers=bad_builder).status_code == 403

    # Authorized builder succeeds and returns zero PII
    ok_resp = client.get("/internal/builder/metrics", headers=_builder_headers())
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert "active_families" in body
    assert "global_ai_spend" in body
    assert "display_name" not in str(body)
    assert "email" not in body


def test_builder_suspend_family_blocks_parent_access(client: TestClient) -> None:
    _record_vpc(client, "fam-susp")
    suspend_resp = client.post(
        "/internal/builder/families/fam-susp/status",
        headers=_builder_headers(),
        json={"status": "SUSPENDED", "reason": "abuse_review"},
    )
    assert suspend_resp.status_code == 200
    assert suspend_resp.json()["account_status"] == "SUSPENDED"

    resp = client.get("/v1/parent/consent", headers=_parent_headers("fam-susp"))
    assert resp.status_code == 403
    assert resp.json()["detail"]["code"] == "ACCOUNT_SUSPENDED"


# ---------------------------------------------------------------------------
# TOTP Enroll, Replay Prevention, Lockout, Clock Skew, Recovery & Sessions
# ---------------------------------------------------------------------------


def test_totp_enroll_verify_replay_clock_skew_and_logs(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
    caplog: Any,
) -> None:
    headers = _parent_headers("fam-totp", email="asha.sharma@example.com")
    caplog.set_level(logging.INFO)

    enroll_resp = client.post("/v1/parent/totp/enroll", headers=headers)
    assert enroll_resp.status_code == 200
    assert "X-Server-Time-UTC" in enroll_resp.headers
    data = enroll_resp.json()

    secret = data["setup_key"]
    otpauth = data["otpauth_uri"]
    backup_codes = data["backup_codes"]
    assert otpauth.startswith("otpauth://totp/Mama:a***@e***.com?")
    assert "algorithm=SHA1&digits=6&period=30" in otpauth
    assert data["deep_link_uri"] == otpauth
    assert len(backup_codes) == 8

    # Raw secret must not be stored plaintext in repository
    raw_doc = env_setup.get_totp_enrollment("fam-totp")
    assert raw_doc is not None
    assert secret not in str(raw_doc)
    assert backup_codes[0] not in str(raw_doc)

    # Skewed client header (>60s drift) triggers warning
    skewed_client_time = (datetime.now(timezone.utc) - timedelta(seconds=180)).isoformat()
    code = generate_totp_code(secret)
    verify_resp = client.post(
        "/v1/parent/totp/verify",
        headers={**headers, "X-Client-Time-UTC": skewed_client_time},
        json={"code": code},
    )
    assert verify_resp.status_code == 200
    vdata = verify_resp.json()
    assert vdata["verified"] is True
    assert vdata["clock_skew_warning"] is True
    assert vdata["clock_skew_sec"] >= 170
    assert vdata["totp_elevated_until"] is not None

    # Same-step replay MUST be blocked
    replay_resp = client.post(
        "/v1/parent/totp/verify",
        headers=headers,
        json={"code": code},
    )
    assert replay_resp.status_code == 401
    assert replay_resp.json()["detail"]["code"] == "TOTP_REPLAY_BLOCKED"

    # Secrets, URIs, and backup codes MUST never appear in logs
    log_text = caplog.text
    assert secret not in log_text
    assert otpauth not in log_text
    for bc in backup_codes:
        assert bc not in log_text


def test_totp_five_attempt_lockout_and_recovery_rotation(
    client: TestClient,
) -> None:
    headers = _parent_headers("fam-lock")
    enroll_resp = client.post("/v1/parent/totp/enroll", headers=headers)
    assert enroll_resp.status_code == 200
    secret = enroll_resp.json()["setup_key"]
    backup_codes = enroll_resp.json()["backup_codes"]

    # First 4 wrong attempts return 401
    for _ in range(4):
        r = client.post("/v1/parent/totp/verify", headers=headers, json={"code": "000000"})
        # Guard against astronomically rare valid code match
        if r.status_code == 200:
            r = client.post("/v1/parent/totp/verify", headers=headers, json={"code": "111111"})
        assert r.status_code == 401

    # 5th wrong attempt triggers exponential lockout (429 + Retry-After)
    fifth = client.post("/v1/parent/totp/verify", headers=headers, json={"code": "000000"})
    assert fifth.status_code == 429
    assert fifth.json()["detail"]["code"] == "TOTP_LOCKED"
    assert int(fifth.headers["Retry-After"]) >= 900

    # Recovery with a valid single-use backup code resets lockout & rotates secret
    rec_resp = client.post(
        "/v1/parent/totp/recover",
        headers=headers,
        json={"backup_code": backup_codes[0]},
    )
    assert rec_resp.status_code == 200
    new_secret = rec_resp.json()["setup_key"]
    assert new_secret != secret
    assert rec_resp.json()["remaining_backup_codes"] == 7

    # Consumed backup code cannot be reused
    reuse_resp = client.post(
        "/v1/parent/totp/recover",
        headers=headers,
        json={"backup_code": backup_codes[0]},
    )
    assert reuse_resp.status_code == 401
    assert reuse_resp.json()["detail"]["code"] == "BACKUP_CODE_INVALID"

    # Verify helper unit behavior on pure stdlib TOTP & PBKDF2
    now_ts = 1_700_000_000
    code = generate_totp_code(new_secret, now_ts)
    ok, step = verify_totp_code(new_secret, code, now_ts=now_ts + 25, valid_window=1)
    assert ok is True
    assert step == int(now_ts // 30)
    hashed = hash_backup_code("ABCD-EFGH")
    assert verify_backup_code("abcd efgh", hashed) is True
    assert verify_backup_code("ZZZZ-ZZZZ", hashed) is False


def test_totp_elevation_gate_and_session_revoke_all(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
) -> None:
    _record_vpc(client, "fam-elev")
    headers = _parent_headers("fam-elev")

    # Without TOTP elevation, creating a child is blocked with 403
    denied = client.post(
        "/v1/parent/children",
        headers=headers,
        json={"display_name": "Meera", "age_years": 5},
    )
    assert denied.status_code == 403
    assert denied.json()["detail"]["code"] == "TOTP_ELEVATION_REQUIRED"

    # Elevate via TOTP, then expire totp_elevated_until in storage
    _enroll_and_elevate(client, "fam-elev")
    doc = env_setup.get_parent_session("fam-elev", "sess-1")
    assert doc is not None
    expired = ParentAuthSessionV1.model_validate(doc).model_copy(
        update={"totp_elevated_until": datetime.now(timezone.utc) - timedelta(seconds=1)}
    )
    env_setup.put_parent_session("fam-elev", "sess-1", expired.model_dump(mode="json"))

    denied_expired = client.post(
        "/v1/parent/children",
        headers=headers,
        json={"display_name": "Meera", "age_years": 5},
    )
    assert denied_expired.status_code == 403
    assert denied_expired.json()["detail"]["code"] == "TOTP_ELEVATION_REQUIRED"

    # Session list & revoke-all invalidates existing tokens immediately
    sessions_resp = client.get("/v1/parent/sessions", headers=headers)
    assert sessions_resp.status_code == 200
    assert len(sessions_resp.json()["sessions"]) >= 1

    rev_resp = client.post("/v1/parent/sessions/revoke-all", headers=headers)
    assert rev_resp.status_code == 200
    assert rev_resp.json()["revoked"] is True

    after_revoke = client.get("/v1/parent/sessions", headers=headers)
    assert after_revoke.status_code == 401

    # Also verify a token issued before the watermark is rejected
    old_hdr = _parent_headers("fam-elev", issued_at=int(time.time()) - 10)
    assert client.get("/v1/parent/sessions", headers=old_hdr).status_code == 401


# ---------------------------------------------------------------------------
# Rate Limits, Quotas, Circuit Breaker & Telemetry
# ---------------------------------------------------------------------------


def test_rate_limiter_429_headers_and_concurrency() -> None:
    reset_rate_limiter_for_tests()
    reset_metrics_for_tests()

    t0 = 1000.0
    # timer_heartbeat: 4/60s/child_id
    for _ in range(4):
        hdrs = check_rate_limit("timer_heartbeat", "fam-1:ch-1", now=t0)
        assert hdrs["X-RateLimit-Limit"] == "4"
    with pytest.raises(Exception) as exc_info:
        check_rate_limit("timer_heartbeat", "fam-1:ch-1", now=t0 + 10)
    exc = exc_info.value
    assert exc.status_code == 429  # type: ignore[attr-defined]
    assert int(exc.headers["Retry-After"]) >= 1  # type: ignore[attr-defined]

    # Window rolls over cleanly
    check_rate_limit("timer_heartbeat", "fam-1:ch-1", now=t0 + 61)

    # voice_live_token concurrency=1
    limiter = get_rate_limiter()
    limiter.acquire_concurrency("voice_live_token", "ch-voice")
    with pytest.raises(Exception) as c_exc:
        limiter.acquire_concurrency("voice_live_token", "ch-voice")
    assert c_exc.value.status_code == 429  # type: ignore[attr-defined]
    limiter.release_concurrency("voice_live_token", "ch-voice")
    limiter.acquire_concurrency("voice_live_token", "ch-voice")
    limiter.release_concurrency("voice_live_token", "ch-voice")

    snap = get_metrics_snapshot()
    assert snap["rate_limit_429_total"] >= 2


def test_quota_tiers_builder_override_and_ai_circuit_breaker(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
) -> None:
    # FREE tier allows 1 book upload/day, 30 pages max
    check_and_consume_quota(env_setup, "fam-q", book_uploads=1, book_pages=12)
    with pytest.raises(Exception) as exc_info:
        check_and_consume_quota(env_setup, "fam-q", book_uploads=1, book_pages=5)
    assert exc_info.value.status_code == 429  # type: ignore[attr-defined]

    # Hard cap 30 pages enforced
    with pytest.raises(Exception) as pg_exc:
        check_and_consume_quota(env_setup, "fam-pg", book_uploads=1, book_pages=31)
    assert pg_exc.value.status_code == 429  # type: ignore[attr-defined]

    # Builder overrides tier to PREMIUM and raises book_uploads_daily
    ov_resp = client.post(
        "/internal/builder/families/fam-q/quota-override",
        headers=_builder_headers(),
        json={"plan_tier": PlanTier.PREMIUM.value, "override_limits": {"book_uploads_daily": 6}},
    )
    assert ov_resp.status_code == 200
    assert ov_resp.json()["effective_limits"]["book_uploads_daily"] == 6
    check_and_consume_quota(env_setup, "fam-q", book_uploads=1, book_pages=5)

    # Global AI spend circuit-breaker trips at ceiling (1000 micros from env_setup)
    assert is_circuit_open(env_setup) is False
    record_ai_spend(env_setup, 1000)
    assert is_circuit_open(env_setup) is True
    with pytest.raises(Exception) as cb_exc:
        check_and_consume_quota(env_setup, "fam-q", ai_cost_micros=10)
    assert cb_exc.value.status_code == 429  # type: ignore[attr-defined]
    assert cb_exc.value.detail["code"] == "AI_CIRCUIT_BREAKER_OPEN"  # type: ignore[attr-defined]

    # Reset via builder endpoint
    reset_resp = client.post(
        "/internal/builder/ai-budget",
        headers=_builder_headers(),
        json={"daily_ai_spend_ceiling_micros": 5000, "reset_spend": True},
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["circuit_open"] is False
    assert get_ai_budget_state(env_setup)["daily_ai_spend_micros"] == 0

    # Also verify direct set_ai_budget_ceiling helper
    set_ai_budget_ceiling(env_setup, 2000)
    assert is_circuit_open(env_setup) is False


def test_telemetry_rejects_pii_and_ad_id(env_setup: InMemoryStorageBackend) -> None:
    evt = emit_telemetry("pack_loaded", "fam-t", metadata={"pack_count": 1}, storage=env_setup)
    assert evt.event_type == "pack_loaded"
    with pytest.raises(ValidationError):
        emit_telemetry("bad_evt", "fam-t", metadata={"ad_id": "12345"}, storage=env_setup)
    with pytest.raises(ValidationError):
        emit_telemetry("bad_evt", "fam-t", metadata={"display_name": "Riya"}, storage=env_setup)


# ---------------------------------------------------------------------------
# Multi-Child Profiles, Encryption at Rest & Tenant Isolation
# ---------------------------------------------------------------------------


def test_multichild_limit_vpc_encryption_and_isolation(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
    caplog: Any,
) -> None:
    # VPC with allow_real_name=False blocks child creation
    _record_vpc(client, "fam-novpc", allow_real_name=False)
    _enroll_and_elevate(client, "fam-novpc")
    blocked = client.post(
        "/v1/parent/children",
        headers=_parent_headers("fam-novpc"),
        json={"display_name": "Kabir", "age_years": 4},
    )
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "REAL_NAME_NOT_CONSENTED"

    # Family A creates 5 siblings; 6th rejected with 409
    _record_vpc(client, "fam-a", allow_real_name=True)
    _enroll_and_elevate(client, "fam-a")
    hdr_a = _parent_headers("fam-a")
    caplog.set_level(logging.INFO)
    created_ids: list[str] = []
    for idx in range(5):
        name = f"SiblingSecretName{idx}"
        resp = client.post(
            "/v1/parent/children",
            headers=hdr_a,
            json={"display_name": name, "age_years": 4 + (idx % 3)},
        )
        assert resp.status_code == 201
        child = resp.json()
        assert child["display_name"] == name
        created_ids.append(child["child_id"])

        # Raw stored doc must contain ciphertext, NEVER plaintext display_name
        raw_doc = env_setup.get_child(child["child_id"])
        assert raw_doc is not None
        assert name not in str(raw_doc)
        assert raw_doc["display_name"].startswith("v1:")

        # Plaintext child name must never appear in logs
        assert name not in caplog.text

    sixth = client.post(
        "/v1/parent/children",
        headers=hdr_a,
        json={"display_name": "SixthKid", "age_years": 5},
    )
    assert sixth.status_code == 409
    assert sixth.json()["detail"]["code"] == "CHILD_LIMIT_EXCEEDED"

    # Cross-family isolation: Family B cannot read/update/delete Family A's child
    _record_vpc(client, "fam-b", allow_real_name=True)
    _enroll_and_elevate(client, "fam-b")
    hdr_b = _parent_headers("fam-b")
    assert client.get(f"/v1/parent/children/{created_ids[0]}", headers=hdr_b).status_code == 404
    assert (
        client.patch(
            f"/v1/parent/children/{created_ids[0]}",
            headers=hdr_b,
            json={"cap_minutes": 20},
        ).status_code
        == 404
    )
    assert client.delete(f"/v1/parent/children/{created_ids[0]}", headers=hdr_b).status_code == 404
    assert client.get(f"/v1/timer/{created_ids[0]}", headers=hdr_b).status_code == 403


# ---------------------------------------------------------------------------
# Timer Monotonic Rollback, Reboot Safety, Soft Wrap, Lock & Override
# ---------------------------------------------------------------------------


def test_timer_rollback_reboot_soft_wrap_lock_and_override(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
) -> None:
    fam, ch = "fam-tmr", "ch-tmr"
    env_setup.put_child(ch, {"child_id": ch, "family_id": fam, "cap_minutes": 10})

    # Seed baseline (cap = 10 min = 600s, SOFT_WRAP starts at 480s)
    l0 = apply_heartbeat(env_setup, fam, ch, boot_id="boot-1", monotonic_ms=100_000)
    assert l0.consumed_sec == 0
    assert l0.lock_state == LockState.ACTIVE

    # Advance +300s
    l1 = apply_heartbeat(env_setup, fam, ch, boot_id="boot-1", monotonic_ms=400_000)
    assert l1.consumed_sec == 300
    assert l1.lock_state == LockState.ACTIVE

    # Rollback attempt on same boot_id is ignored & watermark preserved
    l_rb = apply_heartbeat(env_setup, fam, ch, boot_id="boot-1", monotonic_ms=200_000)
    assert l_rb.consumed_sec == 300
    assert l_rb.last_monotonic_ms == 400_000

    # Paused heartbeat does not accumulate active time
    l_p = apply_heartbeat(
        env_setup, fam, ch, boot_id="boot-1", monotonic_ms=500_000, paused=True
    )
    assert l_p.consumed_sec == 300
    assert l_p.paused is True

    # Resume and reboot (new boot_id): consumed_sec MUST be preserved
    l_rb_ok = apply_heartbeat(
        env_setup, fam, ch, boot_id="boot-2", monotonic_ms=5_000, paused=False
    )
    assert l_rb_ok.consumed_sec == 300
    assert l_rb_ok.boot_id == "boot-2"

    # Advance +180s -> 480s = cap*60 - 120 -> SOFT_WRAP
    l_sw = apply_heartbeat(env_setup, fam, ch, boot_id="boot-2", monotonic_ms=185_000)
    assert l_sw.consumed_sec == 480
    assert l_sw.lock_state == LockState.SOFT_WRAP

    # Advance +200s -> clamped at 600s -> LOCKED
    l_lk = apply_heartbeat(env_setup, fam, ch, boot_id="boot-2", monotonic_ms=385_000)
    assert l_lk.consumed_sec == 600
    assert l_lk.lock_state == LockState.LOCKED

    # Pure helper boundary checks
    assert compute_lock_state(479, 10) == LockState.ACTIVE
    assert compute_lock_state(480, 10) == LockState.SOFT_WRAP
    assert compute_lock_state(600, 10) == LockState.LOCKED

    # Override endpoint requires TOTP elevation, increments override_count, unlocks child
    hdr = _parent_headers(fam)
    assert (
        client.post(
            "/v1/timer/override", headers=hdr, json={"child_id": ch, "cap_minutes": 15}
        ).status_code
        == 403
    )

    _enroll_and_elevate(client, fam)
    ov = client.post(
        "/v1/timer/override", headers=hdr, json={"child_id": ch, "cap_minutes": 15}
    )
    assert ov.status_code == 200
    assert ov.json()["cap_minutes"] == 15
    assert ov.json()["override_count"] == 1
    assert ov.json()["lock_state"] == LockState.ACTIVE.value

    # Heartbeat HTTP route enforces 4/60s/child_id rate limit
    for idx in range(4):
        hb = client.post(
            "/v1/timer/heartbeat",
            headers=hdr,
            json={"child_id": "ch-rl", "boot_id": "b-1", "monotonic_ms": 1000 + idx * 1000},
        )
        assert hb.status_code == 200
    hb_blocked = client.post(
        "/v1/timer/heartbeat",
        headers=hdr,
        json={"child_id": "ch-rl", "boot_id": "b-1", "monotonic_ms": 10_000},
    )
    assert hb_blocked.status_code == 429
    assert "Retry-After" in hb_blocked.headers

    # Keep formatter import exercised to verify structured PII redaction integration
    formatter = PiiRedactingJsonFormatter()
    rec = logging.LogRecord(
        name="mama.test",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="hello",
        args=(),
        exc_info=None,
    )
    rec.structured = {"display_name": "SecretChild", "ok": True}  # type: ignore[attr-defined]
    assert "SecretChild" not in formatter.format(rec)


# ---------------------------------------------------------------------------
# Cascading DPDP Deletion (Child & Full Family Account)
# ---------------------------------------------------------------------------


def test_cascading_dpdp_delete_child_and_family(
    client: TestClient,
    env_setup: InMemoryStorageBackend,
) -> None:
    _record_vpc(client, "fam-del", allow_real_name=True)
    _enroll_and_elevate(client, "fam-del")
    hdr = _parent_headers("fam-del")

    c1 = client.post(
        "/v1/parent/children", headers=hdr, json={"display_name": "KidOne", "age_years": 4}
    ).json()["child_id"]
    c2 = client.post(
        "/v1/parent/children", headers=hdr, json={"display_name": "KidTwo", "age_years": 6}
    ).json()["child_id"]

    # Seed timer ledgers, telemetry, concept card, pack, quarantine item
    apply_heartbeat(env_setup, "fam-del", c1, boot_id="b1", monotonic_ms=1000)
    apply_heartbeat(env_setup, "fam-del", c2, boot_id="b1", monotonic_ms=1000)
    emit_telemetry("scene_done", "fam-del", child_id=c1, storage=env_setup)
    emit_telemetry("scene_done", "fam-del", child_id=c2, storage=env_setup)
    env_setup.put_concept_card("cc-1", {"card_id": "cc-1", "family_id": "fam-del"})
    env_setup.put_daily_pack("pk-1", {"pack_id": "pk-1", "family_id": "fam-del", "child_id": c1})
    env_setup.put_quarantine_item("qr-1", {"item_id": "qr-1", "family_id": "fam-del", "child_id": c1})

    # Seed unrelated family that must stay intact
    env_setup.put_family("fam-keep", {"family_id": "fam-keep"})

    # Delete child c1
    del_c1 = client.delete(f"/v1/parent/children/{c1}", headers=hdr)
    assert del_c1.status_code == 200
    assert del_c1.json()["deleted"] is True
    assert env_setup.get_child(c1) is None
    assert env_setup.get_daily_pack("pk-1") is None
    assert env_setup.get_quarantine_item("qr-1") is None
    assert env_setup.get_child(c2) is not None  # Sibling preserved

    # Delete entire family account
    del_fam = client.delete("/v1/parent/account", headers=hdr)
    assert del_fam.status_code == 200
    assert env_setup.get_family("fam-del") is None
    assert env_setup.get_child(c2) is None
    assert env_setup.get_totp_enrollment("fam-del") is None
    assert env_setup.list_consents("fam-del") == []
    assert env_setup.list_parent_sessions("fam-del") == []
    assert env_setup.list_telemetry_events("fam-del") == []
    assert env_setup.list_concept_cards("fam-del") == []
    assert env_setup.get_family("fam-keep") is not None
