package com.mama.educator.contracts

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
enum class ModuleId {
    @SerialName("phonics_echo") PHONICS_ECHO,
    @SerialName("number_grab") NUMBER_GRAB,
    @SerialName("sort_classify") SORT_CLASSIFY,
    @SerialName("cause_effect") CAUSE_EFFECT,
    @SerialName("story_sequence") STORY_SEQUENCE,
    @SerialName("pattern_mat") PATTERN_MAT,
    @SerialName("habits_emotion") HABITS_EMOTION,
    @SerialName("book_scavenger") BOOK_SCAVENGER,
}

@Serializable
enum class InteractionType {
    @SerialName("tap") TAP,
    @SerialName("drag_drop") DRAG_DROP,
    @SerialName("sort") SORT,
    @SerialName("trace") TRACE,
    @SerialName("voice_turn") VOICE_TURN,
}

@Serializable
enum class LanguageTag {
    @SerialName("en-IN") EN_IN,
    @SerialName("hi-IN") HI_IN,
    @SerialName("mr-IN") MR_IN,
    @SerialName("ta-IN") TA_IN,
    @SerialName("te-IN") TE_IN,
    @SerialName("hinglish") HINGLISH,
    @SerialName("tinglish") TINGLISH,
    @SerialName("tanglish") TANGLISH,
    @SerialName("minglish") MINGLISH,
}

@Serializable
enum class AssetKind {
    @SerialName("sprite_image") SPRITE_IMAGE,
    @SerialName("layered_svg") LAYERED_SVG,
    @SerialName("lottie_anim") LOTTIE_ANIM,
    @SerialName("micro_video") MICRO_VIDEO,
    @SerialName("tts_audio") TTS_AUDIO,
    @SerialName("music_track") MUSIC_TRACK,
    @SerialName("sfx") SFX,
}

@Serializable
enum class Verdict {
    @SerialName("APPROVED") APPROVED,
    @SerialName("QUARANTINED") QUARANTINED,
    @SerialName("REJECTED") REJECTED,
}

@Serializable
enum class LockState {
    @SerialName("ACTIVE") ACTIVE,
    @SerialName("SOFT_WRAP") SOFT_WRAP,
    @SerialName("LOCKED") LOCKED,
}

@Serializable
enum class SourceTier {
    @SerialName("evergreen") EVERGREEN,
    @SerialName("personalized") PERSONALIZED,
}

@Serializable
enum class AccountStatus {
    @SerialName("ACTIVE") ACTIVE,
    @SerialName("SUSPENDED") SUSPENDED,
}

@Serializable
enum class TotpStatus {
    @SerialName("PENDING") PENDING,
    @SerialName("ACTIVE") ACTIVE,
    @SerialName("REVOKED") REVOKED,
}

@Serializable
enum class PlanTier {
    @SerialName("FREE") FREE,
    @SerialName("STANDARD") STANDARD,
    @SerialName("PREMIUM") PREMIUM,
}

@Serializable
data class ConsentReceiptV1(
    @SerialName("consent_id") val consentId: String,
    @SerialName("family_id") val familyId: String,
    @SerialName("consent_version") val consentVersion: String = "1.0",
    @SerialName("accepted_at") val acceptedAt: String,
    @SerialName("vpc_method") val vpcMethod: String,
    @SerialName("allow_real_name") val allowRealName: Boolean = true,
    @SerialName("allow_book_uploads") val allowBookUploads: Boolean = false,
    @SerialName("allow_live_voice") val allowLiveVoice: Boolean = false,
    @SerialName("grievance_ref") val grievanceRef: String,
    @SerialName("revoked_at") val revokedAt: String? = null,
)

@Serializable
data class ChildProfileV1(
    @SerialName("child_id") val childId: String,
    @SerialName("family_id") val familyId: String,
    @SerialName("display_name") val displayName: String,
    @SerialName("age_years") val ageYears: Int,
    @SerialName("avatar_id") val avatarId: String = "avatar_mango",
    @SerialName("preferred_languages") val preferredLanguages: List<LanguageTag> = listOf(LanguageTag.EN_IN),
    @SerialName("cap_minutes") val capMinutes: Int = 15,
    @SerialName("enabled_modules") val enabledModules: List<ModuleId> = ModuleId.entries,
    @SerialName("curriculum_day_index") val curriculumDayIndex: Int = 1,
) {
    init {
        require(ageYears in 4..6) { "ageYears must be 4, 5, or 6" }
        require(capMinutes in 1..30) { "capMinutes must be in 1..30" }
        require(curriculumDayIndex in 1..365) { "curriculumDayIndex must be in 1..365" }
    }
}

@Serializable
data class AssetRef(
    @SerialName("asset_id") val assetId: String,
    @SerialName("asset_kind") val assetKind: AssetKind,
    val sha256: String,
    @SerialName("mime_type") val mimeType: String,
    @SerialName("byte_size") val byteSize: Long,
    @SerialName("duration_ms") val durationMs: Int? = null,
    val resolution: String? = null,
    @SerialName("loudness_lufs") val loudnessLufs: Double? = null,
    @SerialName("local_bundle_path") val localBundlePath: String? = null,
    @SerialName("signed_url_key") val signedUrlKey: String? = null,
) {
    init {
        require(sha256.length == 64) { "sha256 must be 64 hex chars" }
        require(byteSize >= 0) { "byteSize must be >= 0" }
    }
}

@Serializable
data class AnimationCue(
    @SerialName("rig_asset_id") val rigAssetId: String,
    val state: String = "idle",
    @SerialName("lip_sync") val lipSync: Boolean = false,
)

@Serializable
data class MusicCue(
    @SerialName("track_asset_id") val trackAssetId: String,
    val loop: Boolean = true,
    @SerialName("duck_during_voice_db") val duckDuringVoiceDb: Double = -12.0,
    @SerialName("loudness_lufs") val loudnessLufs: Double = -16.0,
) {
    init {
        require(loudnessLufs <= -14.0) { "loudnessLufs must be <= -14.0 for child hearing safety" }
    }
}

@Serializable
data class VideoCue(
    @SerialName("video_asset_id") val videoAssetId: String,
    @SerialName("duration_sec") val durationSec: Int,
    val autoplay: Boolean = false,
    @SerialName("trigger_action") val triggerAction: String = "tap_to_watch",
    @SerialName("captions_text") val captionsText: String? = null,
) {
    init {
        require(durationSec in 3..15) { "durationSec must be in 3..15" }
        require(!autoplay) { "autoplay must always be false" }
    }
}

@Serializable
data class ParentAuditEvent(
    @SerialName("artifact_id") val artifactId: String,
    val verdict: Verdict,
    val reasons: List<String> = emptyList(),
    val confidence: Double,
    @SerialName("reviewed_by_parent_at") val reviewedByParentAt: String? = null,
) {
    init {
        require(confidence in 0.0..1.0) { "confidence must be in 0.0..1.0" }
    }
}

@Serializable
data class PackScene(
    @SerialName("scene_id") val sceneId: String,
    val module: ModuleId,
    val interaction: InteractionType,
    @SerialName("mama_prompt") val mamaPrompt: String,
    @SerialName("mama_prompt_template") val mamaPromptTemplate: String? = null,
    @SerialName("localized_prompts") val localizedPrompts: Map<String, String> = emptyMap(),
    val assets: List<String> = emptyList(),
    @SerialName("media_assets") val mediaAssets: List<AssetRef> = emptyList(),
    @SerialName("concept_card_ids") val conceptCardIds: List<String> = emptyList(),
    @SerialName("max_sec") val maxSec: Int,
    @SerialName("wrap_safe") val wrapSafe: Boolean = true,
    @SerialName("animation_cue") val animationCue: AnimationCue? = null,
    @SerialName("music_cue") val musicCue: MusicCue? = null,
    @SerialName("video_cue") val videoCue: VideoCue? = null,
) {
    init {
        require(maxSec in 1..180) { "maxSec must be in 1..180" }
    }
}

@Serializable
data class DailyPackV1(
    @SerialName("pack_id") val packId: String,
    @SerialName("date_ist") val dateIst: String,
    @SerialName("day_index") val dayIndex: Int? = null,
    @SerialName("age_years") val ageYears: Int? = null,
    @SerialName("source_tier") val sourceTier: SourceTier = SourceTier.EVERGREEN,
    @SerialName("theme_id") val themeId: String? = null,
    @SerialName("cap_minutes") val capMinutes: Int = 15,
    @SerialName("modules_used") val modulesUsed: List<ModuleId>,
    val scenes: List<PackScene>,
    @SerialName("scene_verdicts") val sceneVerdicts: List<ParentAuditEvent> = emptyList(),
    @SerialName("parent_agent_verdict") val parentAgentVerdict: Verdict,
) {
    init {
        require(capMinutes in 1..30) { "capMinutes must be in 1..30" }
        val allowed = modulesUsed.toSet()
        require(scenes.all { it.module in allowed }) {
            "Every scene module must be listed in modulesUsed"
        }
        val ageCeiling = when (ageYears) {
            4 -> 90
            5 -> 120
            else -> 180
        }
        require(scenes.all { it.maxSec <= ageCeiling }) {
            "Every scene maxSec must be <= $ageCeiling for ageYears=$ageYears"
        }
    }
}

@Serializable
data class EvergreenPackEntry(
    @SerialName("pack_id") val packId: String,
    @SerialName("age_years") val ageYears: Int,
    @SerialName("day_index") val dayIndex: Int,
    @SerialName("theme_id") val themeId: String,
    val sha256: String,
    @SerialName("byte_size") val byteSize: Long,
)

@Serializable
data class EvergreenCatalogManifestV1(
    @SerialName("catalog_version") val catalogVersion: String,
    @SerialName("generated_at") val generatedAt: String,
    @SerialName("pack_count") val packCount: Int,
    @SerialName("scene_count") val sceneCount: Int,
    @SerialName("supported_languages") val supportedLanguages: List<LanguageTag>,
    @SerialName("modalities_included") val modalitiesIncluded: List<AssetKind>,
    val entries: List<EvergreenPackEntry>,
    @SerialName("shared_assets") val sharedAssets: List<AssetRef> = emptyList(),
) {
    init {
        require(packCount >= 540) { "Evergreen catalog must contain >= 540 packs" }
    }
}

@Serializable
data class TimerLedger(
    @SerialName("family_id") val familyId: String,
    @SerialName("child_id") val childId: String = "default",
    @SerialName("date_ist") val dateIst: String,
    @SerialName("cap_minutes") val capMinutes: Int = 15,
    @SerialName("consumed_sec") val consumedSec: Int = 0,
    @SerialName("last_monotonic_ms") val lastMonotonicMs: Long = 0L,
    @SerialName("boot_id") val bootId: String = "boot-0",
    val paused: Boolean = false,
    @SerialName("lock_state") val lockState: LockState = LockState.ACTIVE,
    @SerialName("override_count") val overrideCount: Int = 0,
) {
    init {
        require(capMinutes in 1..30) { "capMinutes must be in 1..30" }
        require(consumedSec >= 0) { "consumedSec must be >= 0" }
        require(lastMonotonicMs >= 0L) { "lastMonotonicMs must be >= 0" }
    }
}

@Serializable
data class ConceptCardV1(
    @SerialName("card_id") val cardId: String,
    @SerialName("family_id") val familyId: String,
    @SerialName("job_id") val jobId: String,
    @SerialName("title_label") val titleLabel: String,
    val objects: List<String> = emptyList(),
    @SerialName("phonics_cues") val phonicsCues: List<String> = emptyList(),
    @SerialName("counting_motifs") val countingMotifs: List<String> = emptyList(),
    @SerialName("source_ngram_hashes") val sourceNgramHashes: List<String> = emptyList(),
    @SerialName("expires_at") val expiresAt: String,
)

@Serializable
data class TotpEnrollmentV1(
    @SerialName("family_id") val familyId: String,
    @SerialName("kms_wrapped_secret") val kmsWrappedSecret: String,
    @SerialName("last_verified_totp_step") val lastVerifiedTotpStep: Long = -1L,
    @SerialName("hashed_backup_codes") val hashedBackupCodes: List<String> = emptyList(),
    @SerialName("failed_attempts") val failedAttempts: Int = 0,
    @SerialName("locked_until") val lockedUntil: String? = null,
    @SerialName("enrolled_at") val enrolledAt: String? = null,
    val status: TotpStatus = TotpStatus.PENDING,
)

@Serializable
data class ParentAuthSessionV1(
    @SerialName("family_id") val familyId: String,
    @SerialName("session_id") val sessionId: String,
    @SerialName("device_label") val deviceLabel: String = "android-device",
    @SerialName("account_status") val accountStatus: AccountStatus = AccountStatus.ACTIVE,
    @SerialName("tokens_valid_after") val tokensValidAfter: String,
    @SerialName("totp_elevated_until") val totpElevatedUntil: String? = null,
    @SerialName("revoked_at") val revokedAt: String? = null,
)

@Serializable
data class UsageQuotaLedgerV1(
    @SerialName("family_id") val familyId: String,
    @SerialName("plan_tier") val planTier: PlanTier = PlanTier.FREE,
    @SerialName("period_date_ist") val periodDateIst: String,
    @SerialName("live_voice_sec_used") val liveVoiceSecUsed: Int = 0,
    @SerialName("book_uploads_today") val bookUploadsToday: Int = 0,
    @SerialName("book_pages_processed") val bookPagesProcessed: Int = 0,
    @SerialName("custom_packs_generated_today") val customPacksGeneratedToday: Int = 0,
    @SerialName("tts_chars_used") val ttsCharsUsed: Int = 0,
    @SerialName("estimated_ai_cost_micros") val estimatedAiCostMicros: Long = 0L,
    @SerialName("builder_override_limits") val builderOverrideLimits: Map<String, Int> = emptyMap(),
)
