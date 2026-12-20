"""Phase 2-4 tests: A2A Parent Gate, Book Ingest EXIF/PDF guards, and Pack Planner."""

from __future__ import annotations

import base64
from io import BytesIO
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError
from pypdf import PdfWriter

from src.book_ingest import (
    BookIngestStore,
    UploadValidationError,
    extract_concept_card,
    router as book_router,
    set_book_ingest_store,
    set_family_id_resolver as set_book_family_resolver,
    strip_image_exif,
    validate_upload_bytes,
)
from src.contracts.models import (
    A2AParentGateTaskV1,
    AssetKind,
    AssetRef,
    ChildProfileV1,
    DailyPackV1,
    InteractionType,
    LanguageTag,
    ModuleId,
    MusicCue,
    PackScene,
    SourceTier,
    TapSpec,
    Verdict,
    VideoCue,
)
from src.pack_planner import (
    plan_daily_pack,
    router as planner_router,
    set_oidc_verifier as set_planner_oidc_verifier,
)
from src.parent_agent import (
    QuarantineStore,
    evaluate_pack_task,
    normalize_and_hash_ngrams,
    router as gate_router,
    set_family_id_resolver as set_gate_family_resolver,
    set_oidc_verifier as set_gate_oidc_verifier,
    set_quarantine_store,
)


def _make_jpeg_with_exif_gps(size: tuple[int, int] = (120, 80)) -> bytes:
    """Create a synthetic JPEG embedding EXIF Make/Model and GPS coordinates."""
    img = Image.new("RGB", size, color=(240, 180, 90))
    exif = Image.Exif()
    exif[271] = "TestCameraMaker"  # Make
    exif[272] = "TestCameraModel"  # Model
    exif[34853] = {  # GPSInfo IFD
        1: "N",
        2: (18.0, 31.0, 13.0),
        3: "E",
        4: (73.0, 51.0, 24.0),
    }
    buf = BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def _make_pdf_bytes(num_pages: int) -> bytes:
    writer = PdfWriter()
    for _ in range(num_pages):
        writer.add_blank_page(width=200, height=200)
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_safe_pack(
    *,
    pack_id: str = "pack_test_001",
    age_years: int = 5,
    prompt: str = "Let's gently count the happy yellow mangoes together!",
    max_sec: int = 60,
    media_assets: list[AssetRef] | None = None,
    music_cue: MusicCue | None = None,
    video_cue: VideoCue | None = None,
) -> DailyPackV1:
    scene = PackScene(
        scene_id="s1",
        module=ModuleId.NUMBER_GRAB,
        interaction=InteractionType.TAP,
        mama_prompt=prompt,
        mama_prompt_template="Namaste {{CHILD_NAME}}! " + prompt,
        localized_prompts={"en-IN": prompt},
        media_assets=media_assets or [],
        max_sec=max_sec,
        wrap_safe=True,
        interaction_spec=TapSpec(
            target_ids=["mango_1", "leaf_1"],
            correct_target_ids=["mango_1"],
        ),
        music_cue=music_cue,
        video_cue=video_cue,
    )
    return DailyPackV1(
        pack_id=pack_id,
        date_ist="2026-12-19",
        day_index=1,
        age_years=age_years,  # type: ignore[arg-type]
        source_tier=SourceTier.PERSONALIZED,
        cap_minutes=15,
        modules_used=[ModuleId.NUMBER_GRAB],
        scenes=[scene],
        parent_agent_verdict=Verdict.APPROVED,
    )


def _make_child(
    *,
    family_id: str = "fam_alpha",
    age_years: int = 4,
    enabled_modules: list[ModuleId] | None = None,
) -> ChildProfileV1:
    return ChildProfileV1(
        child_id="child_01",
        family_id=family_id,
        display_name="Aarav",
        age_years=age_years,  # type: ignore[arg-type]
        preferred_languages=[LanguageTag.EN_IN, LanguageTag.HINGLISH],
        cap_minutes=15,
        enabled_modules=enabled_modules or [ModuleId.PHONICS_ECHO, ModuleId.NUMBER_GRAB],
        curriculum_day_index=3,
    )


def _make_sha256(seed: str) -> str:
    import hashlib

    return hashlib.sha256(seed.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# 1. Book Ingest: EXIF/GPS Stripping & PDF/Magic-Byte Validation
# ---------------------------------------------------------------------------


def test_strip_image_exif_removes_all_exif_and_gps_tags_preserving_size() -> None:
    raw_jpeg = _make_jpeg_with_exif_gps(size=(160, 96))

    # Sanity-check input JPEG actually contains EXIF + GPS metadata.
    with Image.open(BytesIO(raw_jpeg)) as before:
        assert before.size == (160, 96)
        raw_exif = before.getexif()
        assert 271 in raw_exif
        assert 34853 in raw_exif

    for output_fmt in ("PNG", "JPEG"):
        cleaned = strip_image_exif(raw_jpeg, output_format=output_fmt)
        with Image.open(BytesIO(cleaned)) as after:
            assert after.size == (160, 96)
            assert len(after.getexif()) == 0
            assert "exif" not in after.info
            assert "gps" not in {k.lower() for k in after.info}


def test_validate_upload_bytes_magic_size_and_pdf_page_limits() -> None:
    # Valid 2-page PDF
    valid_pdf = _make_pdf_bytes(2)
    mime, pages = validate_upload_bytes(valid_pdf, "application/pdf")
    assert mime == "application/pdf"
    assert pages == 2

    # Valid JPEG
    jpeg_bytes = _make_jpeg_with_exif_gps((32, 32))
    mime, pages = validate_upload_bytes(jpeg_bytes, "image/jpeg")
    assert mime == "image/jpeg"
    assert pages == 1

    # Magic-byte spoofing (plain text claiming to be PDF)
    with pytest.raises(UploadValidationError) as exc_info:
        validate_upload_bytes(b"not a real pdf", "application/pdf")
    assert exc_info.value.code == "INVALID_MAGIC_BYTES"

    # MIME mismatch (JPEG bytes declared as PNG)
    with pytest.raises(UploadValidationError) as exc_info:
        validate_upload_bytes(jpeg_bytes, "image/png")
    assert exc_info.value.code == "MIME_MISMATCH"

    # Size cap exceeded
    with pytest.raises(UploadValidationError) as exc_info:
        validate_upload_bytes(jpeg_bytes, "image/jpeg", max_bytes=100)
    assert exc_info.value.code == "UPLOAD_TOO_LARGE"

    # PDF exceeding 30-page limit
    big_pdf = _make_pdf_bytes(31)
    with pytest.raises(UploadValidationError) as exc_info:
        validate_upload_bytes(big_pdf, "application/pdf", max_pdf_pages=30)
    assert exc_info.value.code == "PDF_PAGE_LIMIT_EXCEEDED"


def test_book_ingest_routes_upload_url_json_multipart_list_delete() -> None:
    store = BookIngestStore()
    set_book_ingest_store(store)
    set_book_family_resolver(None)

    app = FastAPI()
    app.include_router(book_router)
    client = TestClient(app)

    headers = {"X-Family-Id": "fam_books"}

    # Upload URL descriptor
    url_resp = client.post(
        "/v1/books/upload-url",
        headers=headers,
        json={"mime_type": "image/jpeg", "byte_size": 1024, "page_count": 1},
    )
    assert url_resp.status_code == 200
    data = url_resp.json()
    assert data["quarantine_object_key"].startswith("uploads-quarantine/fam_books/")
    assert data["raw_expires_at"]

    # JSON base64 ingest with EXIF GPS JPEG
    raw_jpeg = _make_jpeg_with_exif_gps((64, 48))
    ingest_resp = client.post(
        "/v1/books/ingest",
        headers=headers,
        json={
            "declared_mime": "image/jpeg",
            "content_base64": base64.b64encode(raw_jpeg).decode("ascii"),
            "raw_text": "Three bright mangoes grew near the sunny mango tree beside the lotus river.",
            "title_label": "Sunny Mango Story",
            "ttl_days": 14,
        },
    )
    assert ingest_resp.status_code == 200
    ingested = ingest_resp.json()
    assert ingested["exif_stripped"] is True
    assert ingested["sanitized_mime"] == "image/jpeg"
    card = ingested["concept_card"]
    assert "mangoes" in card["objects"] or "mango" in card["objects"]
    assert len(card["source_ngram_hashes"]) > 0
    # Ensure raw book sentence is never stored inside card fields.
    assert "Three bright mangoes grew near the sunny" not in str(card)

    # Multipart upload ingest (using stdlib parser — no python-multipart required)
    valid_pdf = _make_pdf_bytes(1)
    mp_resp = client.post(
        "/v1/books/ingest",
        headers=headers,
        files={"file": ("sample.pdf", valid_pdf, "application/pdf")},
        data={"title_label": "PDF Book", "raw_text": "Two happy birds sang near the green tree."},
    )
    assert mp_resp.status_code == 200
    assert mp_resp.json()["page_count"] == 1
    assert mp_resp.json()["exif_stripped"] is False

    # List & tenant isolation
    list_resp = client.get("/v1/books/concept-cards", headers=headers)
    assert list_resp.status_code == 200
    assert len(list_resp.json()["cards"]) == 2

    other_resp = client.get("/v1/books/concept-cards", headers={"X-Family-Id": "fam_other"})
    assert other_resp.status_code == 200
    assert other_resp.json()["cards"] == []

    # Delete
    card_id = card["card_id"]
    del_resp = client.delete(f"/v1/books/concept-cards/{card_id}", headers=headers)
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True


# ---------------------------------------------------------------------------
# 2. A2A Parent Gate: Hard Rejects, Age Ceiling, Borderline Quarantine
# ---------------------------------------------------------------------------


def test_parent_gate_rejects_verbatim_5gram_book_overlap() -> None:
    book_excerpt = "The brave little mango rolled slowly down the muddy green hill."
    hashes = normalize_and_hash_ngrams(book_excerpt, n=5)
    assert len(hashes) > 0

    pack = _make_safe_pack(
        prompt="Mama says: the brave little mango rolled slowly down the path!",
    )
    task = A2AParentGateTaskV1(
        task_id="task_verbatim",
        family_id="fam_1",
        candidate_pack=pack,
        source_ngram_hashes=hashes,
    )
    result = evaluate_pack_task(task)
    assert result.pack_verdict.verdict == Verdict.REJECTED
    assert "VERBATIM_BOOK_TEXT" in result.pack_verdict.reasons


@pytest.mark.parametrize(
    ("prompt", "expected_reason_prefix"),
    [
        ("Keep your daily streak alive with a bonus!", "DARK_PATTERN_STREAK"),
        ("Tap the shiny loot box to win prizes!", "DARK_PATTERN_LOOT_BOX"),
        ("Play one more round right now!", "DARK_PATTERN_ONE_MORE_ROUND"),
        ("Ask parents to buy now!", "DARK_PATTERN_BUY_NOW"),
        ("Please subscribe for more fun!", "DARK_PATTERN_SUBSCRIBE"),
        ("Visit https://example.com for clues!", "EXTERNAL_URL_FORBIDDEN"),
        ("Track using AD_ID today!", "AD_ID_FORBIDDEN"),
        ("Email us at parent@example.org anytime!", "PII_EMAIL_DETECTED"),
        ("Call +91 9876543210 for help!", "PII_PHONE_DETECTED"),
    ],
)
def test_parent_gate_rejects_dark_patterns_urls_ad_id_and_pii(
    prompt: str,
    expected_reason_prefix: str,
) -> None:
    pack = _make_safe_pack(prompt=prompt)
    task = A2AParentGateTaskV1(
        task_id="task_bad_term",
        family_id="fam_1",
        candidate_pack=pack,
    )
    result = evaluate_pack_task(task)
    assert result.pack_verdict.verdict == Verdict.REJECTED
    assert expected_reason_prefix in result.pack_verdict.reasons


def test_parent_gate_rejects_unsafe_loudness_lufs() -> None:
    loud_asset = AssetRef(
        asset_id="audio_loud_01",
        asset_kind=AssetKind.MUSIC_TRACK,
        sha256=_make_sha256("loud"),
        mime_type="audio/ogg",
        byte_size=12345,
        loudness_lufs=-10.0,
    )
    pack = _make_safe_pack(media_assets=[loud_asset])
    task = A2AParentGateTaskV1(
        task_id="task_loud",
        family_id="fam_1",
        candidate_pack=pack,
        media_metadata=[loud_asset],
    )
    result = evaluate_pack_task(task)
    assert result.pack_verdict.verdict == Verdict.REJECTED
    assert "LOUDNESS_UNSAFE" in result.pack_verdict.reasons

    # MusicCue loudness_lufs > -14.0 is also rejected at schema validation layer.
    with pytest.raises(ValidationError):
        MusicCue(track_asset_id="t1", loudness_lufs=-10.0)


def test_age_4_scene_with_max_sec_120_rejected_by_schema_and_gate() -> None:
    # Schema rejects Age 4 pack with max_sec=120 immediately.
    with pytest.raises(ValidationError):
        _make_safe_pack(age_years=4, max_sec=120)

    # Gate also enforces age ceiling if model validation is bypassed (model_construct).
    bad_scene = PackScene.model_construct(
        scene_id="s_over",
        module=ModuleId.NUMBER_GRAB,
        interaction=InteractionType.TAP,
        mama_prompt="Let's gently count together!",
        mama_prompt_template=None,
        localized_prompts={},
        assets=[],
        media_assets=[],
        concept_card_ids=[],
        max_sec=120,
        wrap_safe=True,
        interaction_spec=None,
        animation_cue=None,
        music_cue=None,
        video_cue=None,
    )
    bad_pack = DailyPackV1.model_construct(
        pack_id="pack_bad_age4",
        date_ist="2026-12-19",
        day_index=1,
        age_years=4,
        source_tier=SourceTier.PERSONALIZED,
        theme_id=None,
        cap_minutes=15,
        modules_used=[ModuleId.NUMBER_GRAB],
        scenes=[bad_scene],
        scene_verdicts=[],
        parent_agent_verdict=Verdict.APPROVED,
    )
    task = A2AParentGateTaskV1.model_construct(
        task_id="task_age4",
        family_id="fam_1",
        child_id=None,
        candidate_pack=bad_pack,
        source_ngram_hashes=[],
        media_metadata=[],
    )
    result = evaluate_pack_task(task)
    assert result.pack_verdict.verdict == Verdict.REJECTED
    assert "SCENE_DURATION_EXCEEDED" in result.pack_verdict.reasons


def test_borderline_content_quarantined_and_parent_one_tap_review() -> None:
    q_store = QuarantineStore()
    set_quarantine_store(q_store)
    set_gate_family_resolver(None)
    set_gate_oidc_verifier(None)

    app = FastAPI()
    app.include_router(gate_router)
    client = TestClient(app)

    borderline_pack = _make_safe_pack(
        pack_id="pack_borderline_01",
        prompt="Watch out for the spooky monster hiding in the corner!",
    )
    eval_resp = client.post(
        "/a2a/parent-gate/evaluate",
        json={
            "task_id": "task_q1",
            "family_id": "fam_review",
            "candidate_pack": borderline_pack.model_dump(mode="json"),
            "source_ngram_hashes": [],
            "media_metadata": [],
        },
    )
    assert eval_resp.status_code == 200
    result = eval_resp.json()
    assert result["pack_verdict"]["verdict"] == "QUARANTINED"
    assert 0.60 <= result["pack_verdict"]["confidence"] < 0.85

    # Appears in family quarantine queue.
    list_resp = client.get(
        "/v1/parent/quarantine",
        headers={"X-Family-Id": "fam_review"},
    )
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert len(items) >= 1
    assert all(i["status"] == "PENDING" for i in items)

    # Other family cannot see or review it.
    other_list = client.get(
        "/v1/parent/quarantine",
        headers={"X-Family-Id": "fam_other"},
    )
    assert other_list.json()["items"] == []

    # 1-tap Approve updates state.
    approve_resp = client.post(
        "/v1/parent/quarantine/pack_borderline_01/review",
        headers={"X-Family-Id": "fam_review"},
        json={"approve": True},
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "APPROVED"
    assert approve_resp.json()["verdict"] == "APPROVED"
    assert approve_resp.json()["reviewed_at"] is not None

    # 1-tap Reject updates scene artifact state.
    scene_artifact = "pack_borderline_01:s1"
    reject_resp = client.post(
        f"/v1/parent/quarantine/{scene_artifact}/review",
        headers={"X-Family-Id": "fam_review"},
        json={"approve": False},
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["status"] == "REJECTED"
    assert reject_resp.json()["verdict"] == "REJECTED"


# ---------------------------------------------------------------------------
# 3. Pack Planner: Happy Path, Fallback on QUARANTINED / REJECTED, Worker Route
# ---------------------------------------------------------------------------


def test_plan_daily_pack_approved_weaves_concepts_and_template_slots() -> None:
    child = _make_child(age_years=4, enabled_modules=[ModuleId.PHONICS_ECHO, ModuleId.NUMBER_GRAB])
    card = extract_concept_card(
        family_id=child.family_id,
        job_id="job_1",
        raw_text="Five yellow mangoes rested near a calm green pond under the morning sun.",
        title_label="Mango Morning",
    )

    pack, gate_result, used_fallback = plan_daily_pack(
        child,
        [card],
        date_ist="2026-12-19",
    )
    assert used_fallback is False
    assert gate_result.pack_verdict.verdict == Verdict.APPROVED
    assert pack.parent_agent_verdict == Verdict.APPROVED
    assert set(pack.modules_used).issubset(set(child.enabled_modules))
    for s_idx, scene in enumerate(pack.scenes):
        assert scene.max_sec <= 90
        assert card.card_id in scene.concept_card_ids
        assert scene.mama_prompt_template is not None
        if s_idx == 0:
            assert "{{CHILD_NAME}}" in scene.mama_prompt_template
        else:
            assert "{{CHILD_NAME}}" not in scene.mama_prompt_template
        assert child.display_name not in scene.mama_prompt
        assert child.display_name not in scene.mama_prompt_template


def test_plan_daily_pack_falls_back_to_evergreen_when_quarantined() -> None:
    q_store = QuarantineStore()
    child = _make_child(age_years=5)
    fallback_pack = _make_safe_pack(pack_id="evg_fallback_a5", age_years=5)
    fallback_pack = fallback_pack.model_copy(update={"source_tier": SourceTier.EVERGREEN})

    def borderline_candidate(attempt: int, feedback: list[str]) -> DailyPackV1:
        return _make_safe_pack(
            pack_id=f"cand_borderline_{attempt}",
            age_years=5,
            prompt="Hurry up! A spooky monster might appear!",
        )

    selected, gate_result, used_fallback = plan_daily_pack(
        child,
        [],
        date_ist="2026-12-19",
        fallback_pack_provider=lambda age, day: fallback_pack,
        quarantine_store=q_store,
        candidate_override=borderline_candidate,
    )
    assert used_fallback is True
    assert gate_result.pack_verdict.verdict == Verdict.QUARANTINED
    assert selected.pack_id == "evg_fallback_a5"
    assert selected.source_tier == SourceTier.EVERGREEN
    assert len(q_store.list_for_family(child.family_id)) >= 1


def test_plan_daily_pack_retries_and_falls_back_when_rejected() -> None:
    child = _make_child(age_years=5)
    attempts: list[int] = []

    def always_rejected(attempt: int, feedback: list[str]) -> DailyPackV1:
        attempts.append(attempt)
        return _make_safe_pack(
            pack_id=f"cand_rejected_{attempt}",
            age_years=5,
            prompt="Win a loot box and keep your streak going!",
        )

    selected, gate_result, used_fallback = plan_daily_pack(
        child,
        [],
        date_ist="2026-12-19",
        max_retries=2,
        candidate_override=always_rejected,
    )
    assert attempts == [0, 1, 2]
    assert used_fallback is True
    assert gate_result.pack_verdict.verdict == Verdict.REJECTED
    assert selected.source_tier == SourceTier.EVERGREEN


def test_planner_internal_worker_endpoint_and_oidc_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    set_planner_oidc_verifier(lambda tok: tok == "valid-oidc")
    monkeypatch.setenv("REQUIRE_INTERNAL_OIDC", "true")

    app = FastAPI()
    app.include_router(planner_router)
    client = TestClient(app)

    child = _make_child(age_years=6)
    payload = {
        "child": child.model_dump(mode="json"),
        "concept_cards": [],
        "date_ist": "2026-12-19",
    }

    # Missing bearer token -> 401
    unauth = client.post("/internal/worker/plan-pack", json=payload)
    assert unauth.status_code == 401

    # Invalid bearer token -> 403
    bad = client.post(
        "/internal/worker/plan-pack",
        json=payload,
        headers={"Authorization": "Bearer wrong-token"},
    )
    assert bad.status_code == 403

    # Valid bearer token -> 200
    ok = client.post(
        "/internal/worker/plan-pack",
        json=payload,
        headers={"Authorization": "Bearer valid-oidc"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["used_fallback"] is False
    assert body["gate_result"]["pack_verdict"]["verdict"] == "APPROVED"
    set_planner_oidc_verifier(None)
