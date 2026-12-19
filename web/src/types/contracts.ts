/**
 * Strict TypeScript contract definitions mirroring src/contracts/models.py.
 * Shared across pwa-shell, pwa-child, and pwa-parent.
 */

export type LanguageTag =
  | 'en-IN'
  | 'hi-IN'
  | 'mr-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'hinglish'
  | 'tinglish'
  | 'tanglish'
  | 'minglish';

export type ModuleId =
  | 'phonics_echo'
  | 'number_grab'
  | 'sort_classify'
  | 'cause_effect'
  | 'story_sequence'
  | 'pattern_mat'
  | 'habits_emotion'
  | 'book_scavenger';

export type InteractionType =
  | 'tap'
  | 'drag_drop'
  | 'sort'
  | 'trace'
  | 'voice_turn';

export type LockState = 'ACTIVE' | 'SOFT_WRAP' | 'LOCKED';

export type AgeYears = 4 | 5 | 6;

export type AssetKind =
  | 'sprite_image'
  | 'layered_svg'
  | 'lottie_anim'
  | 'micro_video'
  | 'tts_audio'
  | 'music_track'
  | 'sfx';

export type Verdict = 'APPROVED' | 'QUARANTINED' | 'REJECTED';

export type SourceTier = 'evergreen' | 'personalized';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED';

export type TotpStatus = 'PENDING' | 'ACTIVE' | 'REVOKED';

export type PlanTier = 'FREE' | 'STANDARD' | 'PREMIUM';

export type IngestionStatus =
  | 'PENDING'
  | 'EXIF_STRIPPED'
  | 'EXTRACTED'
  | 'FAILED'
  | 'DELETED';

export type QuarantineStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export const ALL_LANGUAGES: readonly LanguageTag[] = [
  'en-IN',
  'hi-IN',
  'mr-IN',
  'ta-IN',
  'te-IN',
  'hinglish',
  'tinglish',
  'tanglish',
  'minglish',
] as const;

export const LANGUAGE_LABELS: Record<LanguageTag, string> = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी',
  'mr-IN': 'मराठी',
  'ta-IN': 'தமிழ்',
  'te-IN': 'తెలుగు',
  hinglish: 'Hinglish',
  tinglish: 'Tinglish',
  tanglish: 'Tanglish',
  minglish: 'Minglish',
};

export const ALL_MODULES: readonly ModuleId[] = [
  'phonics_echo',
  'number_grab',
  'sort_classify',
  'cause_effect',
  'story_sequence',
  'pattern_mat',
  'habits_emotion',
  'book_scavenger',
] as const;

export const MODULE_LABELS: Record<ModuleId, string> = {
  phonics_echo: 'Phonics Echo',
  number_grab: 'Number Grab',
  sort_classify: 'Sort & Classify',
  cause_effect: 'Cause & Effect',
  story_sequence: 'Story Sequence',
  pattern_mat: 'Pattern Mat',
  habits_emotion: 'Habits & Feelings',
  book_scavenger: 'Book Scavenger',
};

export interface ChildProfile {
  child_id: string;
  family_id: string;
  display_name: string;
  age_years: AgeYears;
  avatar_id: string;
  preferred_languages: LanguageTag[];
  cap_minutes: number;
  enabled_modules: ModuleId[];
  curriculum_day_index: number;
  created_at?: string | null;
}
export type ChildProfileV1 = ChildProfile;

export interface TapSpec {
  kind: 'tap';
  target_ids: string[];
  correct_target_ids: string[];
  gentle_retry_cue?: string;
}

export interface DragDropSpec {
  kind: 'drag_drop';
  draggable_ids: string[];
  drop_zone_map: Record<string, string>;
  gentle_retry_cue?: string;
}

export interface SortSpec {
  kind: 'sort';
  buckets: string[];
  item_bucket_map: Record<string, string>;
  gentle_retry_cue?: string;
}

export interface TraceSpec {
  kind: 'trace';
  glyph: string;
  stroke_path_svg: string;
  tolerance_px?: number;
  gentle_retry_cue?: string;
}

export interface VoiceTurnSpec {
  kind: 'voice_turn';
  prompt_key: string;
  expected_cues?: string[];
  language_register?: LanguageTag;
  max_turns?: number;
  offline_touch_choices?: string[];
}

export type InteractionSpec =
  | TapSpec
  | DragDropSpec
  | SortSpec
  | TraceSpec
  | VoiceTurnSpec;

export interface AssetRef {
  asset_id: string;
  asset_kind: AssetKind;
  sha256: string;
  mime_type: string;
  byte_size: number;
  duration_ms?: number | null;
  resolution?: string | null;
  loudness_lufs?: number | null;
  local_bundle_path?: string | null;
  signed_url_key?: string | null;
}

export interface AnimationCue {
  rig_asset_id: string;
  state: string;
  lip_sync: boolean;
}

export interface MusicCue {
  track_asset_id: string;
  loop: boolean;
  duck_during_voice_db: number;
  loudness_lufs: number;
}

export interface VideoCue {
  video_asset_id: string;
  duration_sec: number;
  autoplay: false;
  trigger_action: string;
  captions_text?: string | null;
}

export interface ParentAuditEvent {
  artifact_id: string;
  verdict: Verdict;
  reasons: string[];
  confidence: number;
  reviewed_by_parent_at?: string | null;
}

export interface PackScene {
  scene_id: string;
  module: ModuleId;
  interaction: InteractionType;
  mama_prompt: string;
  mama_prompt_template?: string | null;
  localized_prompts: Record<string, string>;
  assets: string[];
  media_assets?: AssetRef[];
  concept_card_ids?: string[];
  max_sec: number;
  wrap_safe: boolean;
  interaction_spec?: InteractionSpec | null;
  animation_cue?: AnimationCue | null;
  music_cue?: MusicCue | null;
  video_cue?: VideoCue | null;
}

export interface DailyPack {
  pack_id: string;
  date_ist: string;
  day_index?: number | null;
  age_years?: AgeYears | null;
  source_tier?: SourceTier;
  theme_id?: string | null;
  cap_minutes: number;
  modules_used: ModuleId[];
  scenes: PackScene[];
  scene_verdicts?: ParentAuditEvent[];
  parent_agent_verdict: Verdict;
}
export type DailyPackV1 = DailyPack;

export interface EvergreenPackEntry {
  pack_id: string;
  age_years: AgeYears;
  day_index: number;
  theme_id: string;
  sha256: string;
  byte_size: number;
}

export interface EvergreenCatalogManifest {
  catalog_version: string;
  generated_at: string;
  pack_count: number;
  scene_count: number;
  supported_languages: LanguageTag[];
  modalities_included: AssetKind[];
  entries: EvergreenPackEntry[];
  shared_assets?: AssetRef[];
}
export type EvergreenCatalogManifestV1 = EvergreenCatalogManifest;

export interface TimerLedger {
  family_id: string;
  child_id: string;
  date_ist: string;
  cap_minutes: number;
  consumed_sec: number;
  last_monotonic_ms: number;
  boot_id: string;
  paused: boolean;
  lock_state: LockState;
  override_count: number;
}

export interface ConsentReceipt {
  consent_id: string;
  family_id: string;
  consent_version: string;
  accepted_at: string;
  vpc_method: string;
  allow_real_name: boolean;
  allow_book_uploads: boolean;
  allow_live_voice: boolean;
  grievance_ref: string;
  revoked_at?: string | null;
}
export type ConsentReceiptV1 = ConsentReceipt;

export interface UsageQuotaLedger {
  family_id: string;
  plan_tier: PlanTier;
  period_date_ist: string;
  live_voice_sec_used: number;
  book_uploads_today: number;
  book_pages_processed: number;
  custom_packs_generated_today: number;
  tts_chars_used: number;
  estimated_ai_cost_micros: number;
  builder_override_limits?: Record<string, number>;
}
export type UsageQuotaLedgerV1 = UsageQuotaLedger;

export interface QuarantineItem {
  artifact_id: string;
  family_id: string;
  task_id: string;
  pack_id: string;
  scene_id?: string | null;
  verdict: Verdict;
  reasons: string[];
  confidence: number;
  status: QuarantineStatus;
  content_snapshot: Record<string, unknown>;
  created_at: string;
  reviewed_at?: string | null;
}

export interface ConceptCard {
  card_id: string;
  family_id: string;
  job_id: string;
  title_label: string;
  objects: string[];
  phonics_cues: string[];
  counting_motifs: string[];
  source_ngram_hashes?: string[];
  expires_at: string;
  status: IngestionStatus;
}
export type ConceptCardV1 = ConceptCard;

export interface BookIngestionJob {
  job_id: string;
  family_id: string;
  mime_type: string;
  byte_size: number;
  page_count: number;
  exif_stripped: boolean;
  quarantine_object_key?: string | null;
  status: IngestionStatus;
  concept_card_ids: string[];
  created_at: string;
  raw_expires_at: string;
}
export type BookIngestionJobV1 = BookIngestionJob;

export interface AuthStatus {
  authenticated: boolean;
  family_id: string | null;
  csrf_token?: string | null;
  totp_enrolled: boolean;
  totp_elevated: boolean;
  totp_elevated_until?: string | null;
  email_masked?: string | null;
}

export interface ClientConfig {
  google_web_client_id: string;
  app_version: string;
  supported_languages: LanguageTag[];
  modules: ModuleId[];
}

export interface TotpEnrollResponse {
  status: string;
  otpauth_uri: string;
  setup_key: string;
  deep_link_uri: string;
  backup_codes: string[];
}

export interface TotpVerifyResponse {
  verified: boolean;
  status: string;
  totp_elevated_until: string;
  clock_skew_warning: boolean;
  clock_skew_sec: number | null;
  server_time_utc: string;
}

export interface TotpRecoverResponse {
  recovered: boolean;
  status: string;
  otpauth_uri: string;
  setup_key: string;
  deep_link_uri: string;
  remaining_backup_codes: number;
}

export interface ConsentStatusResponse {
  family_id: string;
  active_consent: ConsentReceipt | null;
  history: ConsentReceipt[];
}

export interface LiveVoiceTokenResponse {
  mode: 'LIVE_4_CONSTRAINED' | 'OFFLINE_TTS_FALLBACK';
  session_id?: string;
  ws_url?: string;
  model?: string;
  expire_in_sec?: number;
  expires_at?: string;
  setup?: Record<string, unknown>;
  auth_token?: string;
  ephemeral_token?: string;
  reason?: string;
  fallback_prompt_key?: string;
  child_id: string;
  scene_id: string;
}

export interface BookIngestResponse {
  job: BookIngestionJob;
  concept_card: ConceptCard;
  sanitized_mime: string;
  page_count: number;
  exif_stripped: boolean;
}
