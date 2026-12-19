# EXECUTION PLAN — Mama (Canonical Module-to-Module & Phase-to-Phase Plan)

> Security guardrails, contracts, and the Parent Agent A2A Gate **precede** all content generation so every pack—Evergreen or personalized—ships clean, verified, and secret-free.

## Phase 0: Secret-Zero Guardrails, Contracts v2 & GCP Baseline
- **Module `security-guardrails`:**
  - Harden `.gitignore`, `.dockerignore`, and `.gcloudignore` (done).
  - Rename local branch from `master` to `main` (`git branch -M main`) to match `https://github.com/saurunkar/kiddo` (kept **public** intentionally — template-only client configs such as `google-services.json.example`, zero real keys/keystores/builder UIDs).
  - Add deterministic `scripts/check_secrets.py` (regex + high-entropy + forbidden filename check).
  - Add versioned `.githooks/pre-commit` & `.githooks/pre-push` plus `.github/workflows/secret-scan.yml` (`gitleaks` + `check_secrets.py`).
  - Upgrade `cloudbuild.yaml` with Step-0 hard gate (secret scan + manifest/config hygiene + `uv run pytest`) **before** `docker build` / `docker push`.
- **Module `contracts`:**
  - Fix the `DailyPackV1._validate_modules_match_scenes` validator bug in `src/contracts/models.py` so `pytest` is 100% green.
  - Fix Kotlin parity in `contracts/kotlin/MamaContracts.kt` (`lastMonotonicMs: Long`, `maxSec` `1..180`, `modulesUsed` validation).
  - Add strict Pydantic v2 (`extra="forbid"`), JSON Schema exports, and Kotlin `@Serializable` models for all **9 contract groups**: `ConsentReceiptV1`, `FamilySettingsV1`, `ChildProfileV1`, `DailyPackV1` (with discriminated `interaction_spec`, multimodal `AssetRef` with `asset_kind`, `duration_ms`, `resolution`, `loudness_lufs`, `animation_cue`, `music_cue`, `video_cue` with `autoplay=False`, `wrap_safe`, `scene_verdicts`), `EvergreenCatalogManifestV1`, `TimerLedger` (with `child_id` + `boot_id`), `ConceptCardV1`, `BookIngestionJobV1`, `ParentAuditEvent`, `A2AParentGateTaskV1`, **`ParentAuthSessionV1`**, **`TotpEnrollmentV1`**, **`UsageQuotaLedgerV1`**, **`RateLimitPolicyV1`**, and **`TelemetryEventV1`**.
- **Module `gcp-infra` (`infra/`):**
  - Build on verified `geminisprints26pnq-4819` (`asia-south1`) baseline: Artifact Registry `mama-repo`, GCS bucket `gs://mama-assets-geminisprints26pnq-4819` (with `evergreen/`, `uploads-quarantine/` `24h` TTL, `family-packs/` prefixes or dedicated KMS CMEK buckets where org policy allows), Firestore `(default)` Native + TTL policy, Secret Manager `gemini-api-key` (`asia-south1`), verified enabled APIs (`identitytoolkit`, `cloudtasks`, `cloudscheduler`, `monitoring`), strict **Builder-vs-Customer IAM boundary** (`0` GCP IAM roles for end-users), least-privilege SAs (`mama-gateway-invoker`, `mama-api-sa`, `mama-worker-sa`, `mama-parent-agent-sa`) with **resource-level IAM bindings**, and **GCP API Gateway + Cloud Armor** (`60 req/min/IP`, `10 req/min/IP` on `/v1/auth/*`).
  - CI/CD builds and pushes immutable `sha256:...` digests via keyless Cloud Build (no SA JSON keys; external GitHub OIDC WIF pool in customer-owned orgs) and deploys via the `run.admin` identity.
- **Exit Gate:** `check_secrets.py`, schema export parity tests, and `uv run pytest` are 100% green; zero secrets in repo or container image; digest-pinned `/healthz` stub deploys behind API Gateway.

## Phase 1: Two-Plane Auth (Identity Platform + Google Authenticator TOTP), Quotas, Rate Limiting & Per-Child Timer Core
- **Module `parent-auth-totp-api` (`mama-api`, Plane B):**
  - Validate Identity Platform JWTs forwarded by API Gateway (`aud == WEB_CLIENT_ID`, tenant isolation `request.family_id == token.family_id`).
  - **Google Authenticator (RFC 6238 TOTP):** KMS envelope-encrypted 160-bit Base32 secret (`otpauth://` URI + 8 single-use hashed backup recovery codes), `valid_window=1` (`±30s`), transactional `last_verified_totp_step` replay prevention, `5 attempts / 15 min` lockout + exponential backoff, server UTC header for clock-skew warnings, and `15-minute` `totp_elevated_until` Parent Gate window.
  - Device session list & revocation (`tokens_valid_after`), TOTP rotation via backup code + re-auth, `ConsentReceiptV1` VPC capture/verification, and cascading DPDP right-to-erasure endpoint (Identity Platform UID + Firestore + GCS + active voice tokens).
- **Module `builder-admin-api` (`mama-api`, Plane A — `/internal/builder/*`):**
  - Strictly isolated behind GCP Cloud IAM OIDC + Builder email/subject allowlist (never routed via customer API Gateway).
  - Catalog publish hooks, per-family quota tier overrides (`FREE | STANDARD | PREMIUM`), account suspension (`ACTIVE | SUSPENDED`), global daily AI spend ceiling control, and Builder FinOps/health metrics.
- **Module `quota-ratelimit-engine` (`mama-api`):**
  - Tier 3 per-`family_id` / per-`child_id` / per-`builder_principal` token-bucket rate limiter returning **`HTTP 429`** + `Retry-After` + `X-RateLimit-*` headers.
  - Tier 4 transactional `UsageQuotaLedgerV1` enforcement *before* paid AI/upload calls + **Global Daily AI Spend Circuit-Breaker** degrading gracefully to cached Evergreen + offline TTS.
  - First-party PII-free `TelemetryEventV1` emitter (zero `AD_ID`, zero `display_name`).
- **Module `multi-child-profiles` (`mama-api`):**
  - Multi-child `ChildProfileV1` CRUD (`1..5` children/family): real `display_name` (CMEK at rest; strictly redacted from logs/traces/audits), `age_years` (`4 | 5 | 6`), `avatar_id`, `preferred_languages`, `cap_minutes` (`1..30`, default `15`), `enabled_modules`, `curriculum_day_index`.
- **Module `timer-ledger` (`mama-api`):**
  - Transactional Firestore ledger keyed by `{family_id}_{child_id}_{date_ist}`.
  - Android monotonic clock + `boot_id` delta verification to distinguish legitimate reboots from rollback tampering.
  - Background/interruption auto-pause, soft wrap (`cap - 2m` at `wrap_safe` boundaries), hard lock (`cap`), and parent-only same-day cap adjustment accounting (`override_count`).
- **Exit Gate:** Two-plane IAM isolation (`0` end-user GCP IAM roles, Builder route unreachable from API Gateway), TOTP replay/lockout/clock-skew/recovery tests, `HTTP 429` rate-limit + quota + AI Circuit-Breaker tests, multi-child isolation, reboot/force-close tamper tests, PII-free log audit, and cascading DPDP wipe tests pass.

## Phase 2: Parent Agent A2A Gate & 1-Tap Review Queue
- **Module `parent-agent` (`mama-parent-agent`, `--ingress=internal`):**
  - A2A HTTPS/OIDC service handling `A2AParentGateTaskV1` with per-scene and pack-level verdicts (`APPROVED | QUARANTINED | REJECTED`, `reasons[]`, `confidence`).
  - Deterministic checks: strict schema validity, `max_sec` ceiling per age band (`<=90s` Age 4, `<=120s` Age 5, `<=180s` Age 6), anti-verbatim `source_ngram_hashes[]` overlap check, banned keywords/dark patterns, `autoplay=False` invariant on video cues, child-hearing loudness limit (`<= -16 LUFS`), missing metadata, and PII leak check.
  - Multimodal rubric check: **`gemini-decision-2`** (`v1beta`, `store=False`) calibrated scoring across images, animations, `gemini-omni-1.2-flash` short video keyframes + audio, voice prompts, and `lyria` song lyrics for age 4–6 warmth/tone, Indian cultural/language respect, and safety.
- **Module `review-queue-api` (`mama-api`):**
  - 1-tap Parent Console Approve / Reject queue for `QUARANTINED` custom scenes.
- **Exit Gate:** 100% gate coverage and adversarial/golden-set safety, anti-verbatim, and multilingual tone regression suite pass.

## Phase 3: 6-Month Evergreen Content Bank — 5-Modality Studio (540 Packs, Ages 4–6, Multilingual)
- **Module `evergreen-factory`:**
  - Curriculum blueprint generator across **26 Indian-grounded weekly themes × 8 built-in modules × Ages `4`, `5`, and `6` = 540 unique `DailyPackV1` packs (`3,600+` interactive scenes)** with `{{CHILD_NAME}}` template slots.
  - Every generated pack, scene, and multimodal asset passes **`mama-parent-agent`** and must achieve `APPROVED` before entering the catalog.
- **Module `media-catalog` (5 Content Pipelines):**
  1. **`sprite-studio`:** Shared, content-addressed (`sha256`) PNG transparency sprites, stickers, and layered SVGs (`image_config.task="svg_layering"`) via **`gemini-nano-banana-3`** / **`gemini-nano-banana-2.1`** (`v1beta`, `store=False`).
  2. **`animation-rig-builder`:** Expressive Mama character rigs (Lottie / layered SVG with `idle`, `listening`, `speaking` viseme lip-sync, `encouraging`, `soft_wrap_wave`), animated `trace` stroke guides, and `cause_effect` motion specs.
  3. **`micro-video-studio`:** Action-triggered **`gemini-omni-1.2-flash`** (`v1beta`, `store=False`) short clips (`3s–15s`, first/last-frame transitions & reference-image consistent vignettes) exported via `ffmpeg` as **`360p`** (local offline bundle) and **`720p`** (GCS rolling Wi-Fi cache), loudness-normalized (`-16 LUFS`).
  4. **`voice-bank-studio`:** Multilingual Mama TTS voice bank via **`gemini-3.8-flash-tts`** / **`gemini-3.8-flash-lite-tts`** (`v1beta`, `store=False`) covering `en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, and `minglish`.
  5. **`music-rhyme-studio`:** Original copyright-clean phonics/counting/habit songs via **`lyria-4`** (`v1beta`, `48 kHz` stereo, instrumental style refs only, SynthID + C2PA preserved) + 30s gentle Indian tabla/bansuri/marimba loops & the `cap - 2m` **Soft-Wrap Lullaby** via **`lyria-3-clip-preview`** / **`lyria-3.5`**, normalized with `ffmpeg` (`-16 LUFS`).
- **Module `catalog-packager`:**
  - Builds the **local on-device Android Play Asset Delivery (`install-time`) bundle** containing all 540 manifests, shared sprites, Lottie/SVG animation rigs, core `lyria` music loops & SFX, core TTS, compact `360p` micro-videos, and `EvergreenCatalogManifestV1`.
  - Mirrors the complete 540-pack catalog, `720p` micro-videos, and full per-language TTS + `lyria-4` rhyme bundles to **`gs://mama-assets-geminisprints26pnq-4819/evergreen/`** (`asia-south1`) with `sha256` integrity manifests.
- **Exit Gate:** All 540 packs and 5-modality assets are schema-valid and `APPROVED`; local bundle fits Play Asset Delivery budget; deterministic 180-day progression simulation passes for Ages 4, 5, and 6 with zero parent uploads and zero network calls.

## Phase 4: Book Ingestion Worker & Personalized Overnight Pack Planner
- **Module `book-ingest-worker` (`mama-curriculum-worker`):**
  - Signed upload URLs to `mama-family-uploads-quarantine` (`24h` TTL) with MIME magic-byte check, max page/size/daily quotas, and PDF bomb guard.
  - EXIF/metadata stripping **before** persistence; multimodal extraction (`gemini-helium`, Vertex AI ADC, `store=False`) -> `ConceptCardV1` with `source_ngram_hashes[]`, `gemini-embedding-2` vectors, and Firestore TTL/delete hooks.
- **Module `pack-planner` (`mama-curriculum-worker`):**
  - ADK-Python + `gemini-helium` / `gemini-4-neon` workflow blending `ChildProfileV1` (age, language preferences, enabled modules), `ConceptCardV1` (when available), and the Evergreen progression cursor -> submits candidate `DailyPackV1` to `mama-parent-agent`.
  - Writes approved custom packs to `mama-family-packs`; routes borderline items to `QUARANTINED` review queue.
- **Exit Gate:** Zero raw book retention past TTL or redistribution; automatic fallback to the 180-day Evergreen Bank whenever no custom pack exists or a pack is `QUARANTINED` / `REJECTED`.

## Phase 5: `gemini-4-live` Multilingual Voice Gateway & Android Child/Parent Client
- **Module `live-voice-gateway` (`mama-api`):**
  - Mints short-lived constrained ephemeral tokens (`POST /v1beta/auth_tokens` with locked `bidiGenerateContentSetup`, `expire_time <= remaining_timer_sec`) for **`gemini-4-live`** over `BidiGenerateContentConstrained` WS (`v1beta`, **omitting `SessionResumptionConfig`** for ZDR).
  - Seeds session history with child `display_name`, `age_years`, current scene prompt, and Indian code-mix mirroring instructions (`en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, `minglish`); enforces UPPERCASE `thinking_level`, `output_audio_transcription`, leading zero-PCM filtering, and hard timer cutoff.
- **Module `android-app` (Kotlin / Jetpack Compose):**
  - Isolated **Child Launcher** (avatar cards, zero login) + 5 tactile engines (`tap`, `drag_drop`, `sort`, `trace`, `voice_turn`) running local 180-day Evergreen packs + `{{CHILD_NAME}}` hydration.
  - **Rich Media Playback:** Compose **Lottie / layered SVG animation player** (Mama lip-sync & stroke guides), bounded offline-capable **`ExoPlayer` / `Media3` micro-video player** (`autoplay=False`, zero recommendations), and **music/rhyme mixer** with automatic voice ducking during `gemini-4-live` / TTS turns plus calm `cap - 2m` lullaby fade-in.
  - **Rolling Wi-Fi GCS Sync** (14–30 day `sha256`-verified `720p` clips, rhymes, and voice bundle cache for each child's `preferred_languages`).
  - **Two-Tier Voice:** Live `gemini-4-live` online + pre-rendered `gemini-3.8-flash-tts` / on-device VAD fallback offline.
  - Isolated **Play Families Parent Gate + Parent Console:** Android **Credential Manager** (Google Sign-In) + **Google Authenticator (`otpauth://` deep-link + Copy Setup Key + QR, `SavedStateHandle`-safe)**, offline **Keystore-sealed TOTP Parent Gate**, VPC consent, multi-child management, `1..30m` slider, book uploads, 1-tap quarantine review, **Parent Usage/Quota Dashboard**, and DPDP delete.
- **Exit Gate:** Verified multilingual/code-mix live voice switching online (English, Hindi, Marathi, Tamil, Telugu, Hinglish, Tinglish, Tanglish, Minglish) AND zero-stall 15-minute offline sessions across Ages 4, 5, and 6.

## Phase 6: Security, Play Store Families Audit & `asia-south1` Production Launch
- **Module `release-hardening`:**
  - Full Git history + container layer + APK/AAB secret scan (`gitleaks` + `check_secrets.py`).
  - Android merged-manifest & SDK audit (confirm zero `AD_ID`/AAID, zero ad SDKs, `RECORD_AUDIO` scoped strictly to `VOICE_TURN`).
  - DPDP deletion SLA drill, Cloud Armor WAF/rate-limit verification, Cloud Monitoring burn-rate/quarantine alerts, and staged Google Play Families rollout.
- **Exit Gate:** Zero secret/PII findings, Google Play Families approval, and immutable `sha256` digest production release in `asia-south1`.
