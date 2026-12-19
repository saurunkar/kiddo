"""Strict schema definitions for all 9 Mama core data contract groups."""

from __future__ import annotations

import json
from datetime import datetime
from enum import Enum
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ModuleId(str, Enum):
    PHONICS_ECHO = "phonics_echo"
    NUMBER_GRAB = "number_grab"
    SORT_CLASSIFY = "sort_classify"
    CAUSE_EFFECT = "cause_effect"
    STORY_SEQUENCE = "story_sequence"
    PATTERN_MAT = "pattern_mat"
    HABITS_EMOTION = "habits_emotion"
    BOOK_SCAVENGER = "book_scavenger"


class InteractionType(str, Enum):
    TAP = "tap"
    DRAG_DROP = "drag_drop"
    SORT = "sort"
    TRACE = "trace"
    VOICE_TURN = "voice_turn"


class LanguageTag(str, Enum):
    EN_IN = "en-IN"
    HI_IN = "hi-IN"
    MR_IN = "mr-IN"
    TA_IN = "ta-IN"
    TE_IN = "te-IN"
    HINGLISH = "hinglish"
    TINGLISH = "tinglish"
    TANGLISH = "tanglish"
    MINGLISH = "minglish"


class AssetKind(str, Enum):
    SPRITE_IMAGE = "sprite_image"
    LAYERED_SVG = "layered_svg"
    LOTTIE_ANIM = "lottie_anim"
    MICRO_VIDEO = "micro_video"
    TTS_AUDIO = "tts_audio"
    MUSIC_TRACK = "music_track"
    SFX = "sfx"


class Verdict(str, Enum):
    APPROVED = "APPROVED"
    QUARANTINED = "QUARANTINED"
    REJECTED = "REJECTED"


class LockState(str, Enum):
    ACTIVE = "ACTIVE"
    SOFT_WRAP = "SOFT_WRAP"
    LOCKED = "LOCKED"


class SourceTier(str, Enum):
    EVERGREEN = "evergreen"
    PERSONALIZED = "personalized"


class AccountStatus(str, Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"


class TotpStatus(str, Enum):
    PENDING = "PENDING"
    ACTIVE = "ACTIVE"
    REVOKED = "REVOKED"


class PlanTier(str, Enum):
    FREE = "FREE"
    STANDARD = "STANDARD"
    PREMIUM = "PREMIUM"


class IngestionStatus(str, Enum):
    PENDING = "PENDING"
    EXIF_STRIPPED = "EXIF_STRIPPED"
    EXTRACTED = "EXTRACTED"
    FAILED = "FAILED"
    DELETED = "DELETED"


DateIstStr = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Sha256Str = Annotated[str, Field(pattern=r"^[a-fA-F0-9]{64}$")]
AgeYears = Literal[4, 5, 6]

AGE_MAX_SCENE_SEC: dict[int, int] = {4: 90, 5: 120, 6: 180}
FORBIDDEN_TELEMETRY_KEYS: frozenset[str] = frozenset(
    {
        "ad_id",
        "aaid",
        "gaid",
        "idfa",
        "display_name",
        "child_name",
        "real_name",
        "email",
        "phone",
        "raw_audio",
        "transcript",
    }
)


# ---------------------------------------------------------------------------
# Group 1: ConsentReceiptV1 & FamilySettingsV1
# ---------------------------------------------------------------------------


class ConsentReceiptV1(BaseModel):
    """Immutable DPDP Verifiable Parental Consent (VPC) record."""

    model_config = ConfigDict(extra="forbid")

    consent_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    consent_version: str = Field(default="1.0", min_length=1, max_length=32)
    accepted_at: datetime
    vpc_method: str = Field(min_length=1, max_length=64)
    allow_real_name: bool = True
    allow_book_uploads: bool = False
    allow_live_voice: bool = False
    grievance_ref: str = Field(default="grievance@mama.educator.local", min_length=3, max_length=128)
    revoked_at: datetime | None = None


class FamilySettingsV1(BaseModel):
    """Tenant-level parent configuration and plan tier."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    plan_tier: PlanTier = PlanTier.FREE
    account_status: AccountStatus = AccountStatus.ACTIVE
    default_cap_minutes: int = Field(default=15, ge=1, le=30)
    default_languages: list[LanguageTag] = Field(
        default_factory=lambda: [LanguageTag.EN_IN, LanguageTag.HINGLISH], min_length=1
    )
    max_children: int = Field(default=5, ge=1, le=5)
    updated_at: datetime | None = None


# ---------------------------------------------------------------------------
# Group 2: ChildProfileV1
# ---------------------------------------------------------------------------


class ChildProfileV1(BaseModel):
    """Sibling profile under a parent family tenant (zero child login)."""

    model_config = ConfigDict(extra="forbid")

    child_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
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
    created_at: datetime | None = None


# ---------------------------------------------------------------------------
# Group 3: DailyPackV1, PackScene, InteractionSpec & Multimodal Assets
# ---------------------------------------------------------------------------


class TapSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["tap"] = "tap"
    target_ids: list[str] = Field(min_length=1)
    correct_target_ids: list[str] = Field(min_length=1)
    gentle_retry_cue: str = Field(default="Try tapping gently one more time!", max_length=200)


class DragDropSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["drag_drop"] = "drag_drop"
    draggable_ids: list[str] = Field(min_length=1)
    drop_zone_map: dict[str, str] = Field(min_length=1)
    gentle_retry_cue: str = Field(default="Almost there! Let's try sliding it slowly.", max_length=200)


class SortSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["sort"] = "sort"
    buckets: list[str] = Field(min_length=2)
    item_bucket_map: dict[str, str] = Field(min_length=1)
    gentle_retry_cue: str = Field(default="Let's look closely at the shape and color together.", max_length=200)


class TraceSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["trace"] = "trace"
    glyph: str = Field(min_length=1, max_length=16)
    stroke_path_svg: str = Field(min_length=1, max_length=2000)
    tolerance_px: int = Field(default=28, ge=8, le=80)
    gentle_retry_cue: str = Field(default="Follow the glowing dot with your finger!", max_length=200)


class VoiceTurnSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["voice_turn"] = "voice_turn"
    prompt_key: str = Field(min_length=1, max_length=128)
    expected_cues: list[str] = Field(default_factory=list)
    language_register: LanguageTag = LanguageTag.EN_IN
    max_turns: int = Field(default=3, ge=1, le=8)
    offline_touch_choices: list[str] = Field(default_factory=list)


InteractionSpec = Annotated[
    TapSpec | DragDropSpec | SortSpec | TraceSpec | VoiceTurnSpec,
    Field(discriminator="kind"),
]


class AssetRef(BaseModel):
    """Content-addressed multimodal asset descriptor (no raw gs:// paths)."""

    model_config = ConfigDict(extra="forbid")

    asset_id: str = Field(min_length=1, max_length=128)
    asset_kind: AssetKind
    sha256: Sha256Str
    mime_type: str = Field(min_length=3, max_length=100)
    byte_size: int = Field(ge=0)
    duration_ms: int | None = Field(default=None, ge=0, le=300_000)
    resolution: str | None = Field(default=None, max_length=32)
    loudness_lufs: float | None = Field(default=None, ge=-60.0, le=0.0)
    local_bundle_path: str | None = Field(default=None, max_length=256)
    signed_url_key: str | None = Field(default=None, max_length=256)


class AnimationCue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rig_asset_id: str = Field(min_length=1, max_length=128)
    state: str = Field(default="idle", min_length=1, max_length=64)
    lip_sync: bool = False


class MusicCue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    track_asset_id: str = Field(min_length=1, max_length=128)
    loop: bool = True
    duck_during_voice_db: float = Field(default=-12.0, ge=-30.0, le=0.0)
    loudness_lufs: float = Field(default=-16.0, ge=-40.0, le=-14.0)


class VideoCue(BaseModel):
    """Bounded, action-triggered micro-video cue (autoplay strictly forbidden)."""

    model_config = ConfigDict(extra="forbid")

    video_asset_id: str = Field(min_length=1, max_length=128)
    duration_sec: int = Field(ge=3, le=15)
    autoplay: Literal[False] = False
    trigger_action: str = Field(default="tap_to_watch", min_length=1, max_length=64)
    captions_text: str | None = Field(default=None, max_length=300)


class ParentAuditEvent(BaseModel):
    """Parent Agent A2A gate verdict record for a generated artifact (zero PII)."""

    model_config = ConfigDict(extra="forbid")

    artifact_id: str = Field(min_length=1, max_length=128)
    verdict: Verdict
    reasons: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)
    reviewed_by_parent_at: datetime | None = None


class PackScene(BaseModel):
    """Single micro-activity scene inside a daily pack."""

    model_config = ConfigDict(extra="forbid")

    scene_id: str = Field(min_length=1, max_length=128)
    module: ModuleId
    interaction: InteractionType
    mama_prompt: str = Field(min_length=1, max_length=500)
    mama_prompt_template: str | None = Field(default=None, max_length=500)
    localized_prompts: dict[str, str] = Field(default_factory=dict)
    assets: list[str] = Field(default_factory=list)
    media_assets: list[AssetRef] = Field(default_factory=list)
    concept_card_ids: list[str] = Field(default_factory=list)
    max_sec: int = Field(ge=1, le=180)
    wrap_safe: bool = True
    interaction_spec: InteractionSpec | None = None
    animation_cue: AnimationCue | None = None
    music_cue: MusicCue | None = None
    video_cue: VideoCue | None = None


class DailyPackV1(BaseModel):
    """Version 1 daily curriculum pack for Mama (ages 4-6)."""

    model_config = ConfigDict(extra="forbid")

    pack_id: str = Field(min_length=1, max_length=128)
    date_ist: DateIstStr
    day_index: int | None = Field(default=None, ge=1, le=365)
    age_years: AgeYears | None = None
    source_tier: SourceTier = SourceTier.EVERGREEN
    theme_id: str | None = Field(default=None, max_length=64)
    cap_minutes: int = Field(default=15, ge=1, le=30)
    modules_used: list[ModuleId] = Field(min_length=1)
    scenes: list[PackScene] = Field(min_length=1)
    scene_verdicts: list[ParentAuditEvent] = Field(default_factory=list)
    parent_agent_verdict: Verdict

    @model_validator(mode="after")
    def _validate_pack_invariants(self) -> DailyPackV1:
        allowed_modules = set(self.modules_used)
        age_cap = AGE_MAX_SCENE_SEC[self.age_years] if self.age_years is not None else 180
        for scene in self.scenes:
            if scene.module not in allowed_modules:
                raise ValueError(
                    f"Scene {scene.scene_id!r} uses module {scene.module.value!r} "
                    "not listed in modules_used"
                )
            if scene.max_sec > age_cap:
                raise ValueError(
                    f"Scene {scene.scene_id!r} max_sec={scene.max_sec} exceeds "
                    f"age {self.age_years} ceiling {age_cap}s"
                )
        return self


# ---------------------------------------------------------------------------
# Group 4: EvergreenCatalogManifestV1
# ---------------------------------------------------------------------------


class EvergreenPackEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pack_id: str = Field(min_length=1, max_length=128)
    age_years: AgeYears
    day_index: int = Field(ge=1, le=365)
    theme_id: str = Field(min_length=1, max_length=64)
    sha256: Sha256Str
    byte_size: int = Field(ge=1)


class EvergreenCatalogManifestV1(BaseModel):
    """Integrity manifest for the 6-month (180d x 3 ages = 540 packs) bank."""

    model_config = ConfigDict(extra="forbid")

    catalog_version: str = Field(min_length=1, max_length=64)
    generated_at: datetime
    pack_count: int = Field(ge=540)
    scene_count: int = Field(ge=540)
    supported_languages: list[LanguageTag] = Field(min_length=1)
    modalities_included: list[AssetKind] = Field(min_length=1)
    entries: list[EvergreenPackEntry] = Field(min_length=540)
    shared_assets: list[AssetRef] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Group 5: TimerLedger (Per-Child, Reboot-Safe)
# ---------------------------------------------------------------------------


class TimerLedger(BaseModel):
    """Authoritative daily timer state persisted in Firestore (asia-south1)."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    child_id: str = Field(default="default", min_length=1, max_length=128)
    date_ist: DateIstStr
    cap_minutes: int = Field(default=15, ge=1, le=30)
    consumed_sec: int = Field(default=0, ge=0)
    last_monotonic_ms: int = Field(default=0, ge=0)
    boot_id: str = Field(default="boot-0", min_length=1, max_length=128)
    paused: bool = False
    lock_state: LockState = Field(default=LockState.ACTIVE)
    override_count: int = Field(default=0, ge=0)


# ---------------------------------------------------------------------------
# Group 6: ConceptCardV1 & BookIngestionJobV1
# ---------------------------------------------------------------------------


class ConceptCardV1(BaseModel):
    """Derived, IP-safe curriculum concept card extracted from parent uploads."""

    model_config = ConfigDict(extra="forbid")

    card_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    job_id: str = Field(min_length=1, max_length=128)
    title_label: str = Field(min_length=1, max_length=80)
    objects: list[str] = Field(default_factory=list)
    phonics_cues: list[str] = Field(default_factory=list)
    counting_motifs: list[str] = Field(default_factory=list)
    source_ngram_hashes: list[Sha256Str] = Field(default_factory=list)
    expires_at: datetime
    status: IngestionStatus = IngestionStatus.EXTRACTED


class BookIngestionJobV1(BaseModel):
    """Tracked parent book PDF/photo ingestion job (EXIF stripped, 24h raw TTL)."""

    model_config = ConfigDict(extra="forbid")

    job_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    mime_type: str = Field(min_length=3, max_length=100)
    byte_size: int = Field(ge=1, le=15_728_640)
    page_count: int = Field(default=1, ge=1, le=30)
    exif_stripped: bool = False
    quarantine_object_key: str | None = Field(default=None, max_length=256)
    status: IngestionStatus = IngestionStatus.PENDING
    concept_card_ids: list[str] = Field(default_factory=list)
    created_at: datetime
    raw_expires_at: datetime


# ---------------------------------------------------------------------------
# Group 7: A2AParentGateTaskV1 & A2AParentGateResultV1
# ---------------------------------------------------------------------------


class A2AParentGateTaskV1(BaseModel):
    """Typed A2A task payload submitted to mama-parent-agent."""

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    child_id: str | None = Field(default=None, max_length=128)
    candidate_pack: DailyPackV1
    source_ngram_hashes: list[Sha256Str] = Field(default_factory=list)
    media_metadata: list[AssetRef] = Field(default_factory=list)


class A2AParentGateResultV1(BaseModel):
    """Per-scene and pack-level A2A Parent Agent verdict envelope."""

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=128)
    pack_id: str = Field(min_length=1, max_length=128)
    pack_verdict: ParentAuditEvent
    scene_verdicts: list[ParentAuditEvent] = Field(min_length=1)


# ---------------------------------------------------------------------------
# Group 8: ParentAuthSessionV1 & TotpEnrollmentV1
# ---------------------------------------------------------------------------


class TotpEnrollmentV1(BaseModel):
    """Server-side KMS-wrapped RFC 6238 Google Authenticator enrollment."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    kms_wrapped_secret: str = Field(min_length=1, max_length=2048)
    last_verified_totp_step: int = Field(default=-1, ge=-1)
    hashed_backup_codes: list[str] = Field(default_factory=list)
    failed_attempts: int = Field(default=0, ge=0)
    locked_until: datetime | None = None
    enrolled_at: datetime | None = None
    status: TotpStatus = TotpStatus.PENDING


class ParentAuthSessionV1(BaseModel):
    """Tracked parent authentication session with 15m TOTP Parent Gate window."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    session_id: str = Field(min_length=1, max_length=128)
    device_label: str = Field(default="android-device", min_length=1, max_length=128)
    account_status: AccountStatus = AccountStatus.ACTIVE
    tokens_valid_after: datetime
    totp_elevated_until: datetime | None = None
    revoked_at: datetime | None = None


# ---------------------------------------------------------------------------
# Group 9: UsageQuotaLedgerV1, RateLimitPolicyV1 & TelemetryEventV1
# ---------------------------------------------------------------------------


class UsageQuotaLedgerV1(BaseModel):
    """Transactional per-family usage and AI spend quota ledger."""

    model_config = ConfigDict(extra="forbid")

    family_id: str = Field(min_length=1, max_length=128)
    plan_tier: PlanTier = PlanTier.FREE
    period_date_ist: DateIstStr
    live_voice_sec_used: int = Field(default=0, ge=0)
    book_uploads_today: int = Field(default=0, ge=0)
    book_pages_processed: int = Field(default=0, ge=0)
    custom_packs_generated_today: int = Field(default=0, ge=0)
    tts_chars_used: int = Field(default=0, ge=0)
    estimated_ai_cost_micros: int = Field(default=0, ge=0)
    builder_override_limits: dict[str, int] = Field(default_factory=dict)


class RateLimitPolicyV1(BaseModel):
    """Token-bucket rate limit policy for a route class."""

    model_config = ConfigDict(extra="forbid")

    route_key: str = Field(min_length=1, max_length=128)
    limit: int = Field(ge=1)
    window_sec: int = Field(ge=1)
    lockout_sec: int = Field(default=0, ge=0)
    max_concurrent: int | None = Field(default=None, ge=1)


class TelemetryEventV1(BaseModel):
    """First-party operational telemetry (strictly zero AD_ID or child PII)."""

    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(min_length=1, max_length=128)
    family_id: str = Field(min_length=1, max_length=128)
    child_id: str | None = Field(default=None, max_length=128)
    event_type: str = Field(min_length=1, max_length=64)
    timestamp_utc: datetime
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("metadata")
    @classmethod
    def _reject_pii_or_ad_id_keys(cls, value: dict[str, Any]) -> dict[str, Any]:
        bad_keys = sorted(k for k in value if k.lower() in FORBIDDEN_TELEMETRY_KEYS)
        if bad_keys:
            raise ValueError(f"TelemetryEventV1 metadata forbids PII/ad keys: {bad_keys}")
        return value


# ---------------------------------------------------------------------------
# Group 10: Agentic Mastery Brief & Live UI Tool Call Contracts
# ---------------------------------------------------------------------------


class LiveUiToolName(str, Enum):
    HIGHLIGHT_HINT_TARGET = "highlight_hint_target"
    TRIGGER_MAMA_EXPRESSION = "trigger_mama_expression"
    REPLAY_SLOW_PHONICS = "replay_slow_phonics"
    COMPLETE_VOICE_SCENE = "complete_voice_scene"


class MasteryBriefV1(BaseModel):
    """PII-free pedagogical mastery brief produced by MasteryAnalystAgent."""

    model_config = ConfigDict(extra="forbid")

    child_id: str = Field(min_length=1, max_length=128)
    age_years: Literal[4, 5, 6]
    curriculum_day_index: int = Field(default=1, ge=1, le=180)
    mastered_modules: list[ModuleId] = Field(default_factory=list)
    struggling_modules: list[ModuleId] = Field(default_factory=list)
    recommended_modules: list[ModuleId] = Field(default_factory=list)
    target_phonics_cues: list[str] = Field(default_factory=list, max_length=8)
    target_counting_motifs: list[str] = Field(default_factory=list, max_length=8)
    gentle_scaffolding_note: str = Field(default="", max_length=240)

    @field_validator("gentle_scaffolding_note")
    @classmethod
    def _forbid_raw_pii_markers(cls, value: str) -> str:
        lowered = value.lower()
        for bad in ("display_name", "email", "ad_id", "gaid"):
            if bad in lowered:
                raise ValueError(f"MasteryBriefV1 forbids PII marker: {bad}")
        return value


class LiveUiToolCallV1(BaseModel):
    """Validated NON_BLOCKING UI function call emitted by gemini-4-live."""

    model_config = ConfigDict(extra="forbid")

    call_id: str = Field(min_length=1, max_length=128)
    tool_name: LiveUiToolName
    target_id: str | None = Field(default=None, max_length=64)
    expression: Literal[
        "idle", "listening", "speaking", "encouraging", "soft_wrap_wave"
    ] | None = None
    phonics_cue: str | None = Field(default=None, max_length=64)
    encouragement_badge: str | None = Field(default=None, max_length=64)


# ---------------------------------------------------------------------------
# JSON Schema Export Helpers
# ---------------------------------------------------------------------------

CORE_MODELS: dict[str, type[BaseModel]] = {
    "DailyPackV1": DailyPackV1,
    "TimerLedger": TimerLedger,
    "ParentAuditEvent": ParentAuditEvent,
}

ALL_MODELS: dict[str, type[BaseModel]] = {
    "ConsentReceiptV1": ConsentReceiptV1,
    "FamilySettingsV1": FamilySettingsV1,
    "ChildProfileV1": ChildProfileV1,
    "DailyPackV1": DailyPackV1,
    "PackScene": PackScene,
    "AssetRef": AssetRef,
    "EvergreenCatalogManifestV1": EvergreenCatalogManifestV1,
    "TimerLedger": TimerLedger,
    "ConceptCardV1": ConceptCardV1,
    "BookIngestionJobV1": BookIngestionJobV1,
    "ParentAuditEvent": ParentAuditEvent,
    "A2AParentGateTaskV1": A2AParentGateTaskV1,
    "A2AParentGateResultV1": A2AParentGateResultV1,
    "TotpEnrollmentV1": TotpEnrollmentV1,
    "ParentAuthSessionV1": ParentAuthSessionV1,
    "UsageQuotaLedgerV1": UsageQuotaLedgerV1,
    "RateLimitPolicyV1": RateLimitPolicyV1,
    "TelemetryEventV1": TelemetryEventV1,
    "MasteryBriefV1": MasteryBriefV1,
    "LiveUiToolCallV1": LiveUiToolCallV1,
}


def export_json_schemas(output_dir: Path) -> dict[str, Path]:
    """Write JSON Schema files for core contracts (backward-compatible helper)."""
    output_dir.mkdir(parents=True, exist_ok=True)
    written: dict[str, Path] = {}
    for name, model in CORE_MODELS.items():
        target = output_dir / f"{name}.schema.json"
        target.write_text(
            json.dumps(model.model_json_schema(), indent=2) + "\n",
            encoding="utf-8",
        )
        written[name] = target
    return written


def export_all_json_schemas(output_dir: Path) -> dict[str, Path]:
    """Write JSON Schema files for all 9 Mama contract groups into output_dir."""
    output_dir.mkdir(parents=True, exist_ok=True)
    written: dict[str, Path] = {}
    for name, model in ALL_MODELS.items():
        target = output_dir / f"{name}.schema.json"
        target.write_text(
            json.dumps(model.model_json_schema(), indent=2) + "\n",
            encoding="utf-8",
        )
        written[name] = target
    return written
