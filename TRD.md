# TRD — Mama Technical Requirements Document (GCP-Only Stack, `asia-south1`)

## 1. Architectural Principles
- **GCP-Only Sovereign Stack:** All compute, storage, auth, orchestration, telemetry, KMS keys, and CI/CD reside on Google Cloud with **`asia-south1` (Mumbai)** primary data residency.
- **Security Is Prime (Zero Secrets, Zero Long-Lived Keys):**
  - Workload Identity Federation (WIF) for GitHub Actions -> GCP Cloud Build / Artifact Registry; **service account JSON keys are strictly prohibited everywhere**.
  - `GEMINI_API_KEY` and all sensitive credentials live exclusively in **Secret Manager (`asia-south1` replication)** and **never** enter Git, Docker layers, Cloud Build args, or Android APKs.
- **Immutable Releases:** Build and push Artifact Registry digest-pinned images (`sha256:...`) before `gcloud run deploy --image`.
- **Strict Schema Validation & Traceability:** Every LLM, A2A, API, and catalog payload is validated with Pydantic v2 (`extra="forbid"`), exported JSON Schemas, and mirrored Kotlin `@Serializable` models, with W3C OpenTelemetry trace context propagated end to end.

---

## 2. Prime Security & 4-Layer Secret Prevention Architecture

| Layer | Enforcement Mechanism | Controls |
|---|---|---|
| **1. Ignore Barriers** | `.gitignore`, `.dockerignore`, `.gcloudignore` | Blocks `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.json.key`, `*service-account*.json`, `*credentials*.json`, `client_secret*.json`, `google-services.json`, `.terraform/`, `*.tfstate*`, `WORK_Repos/`. |
| **2. Local Hooks & GitHub CI** | `.githooks/pre-commit`, `.githooks/pre-push`, `.github/workflows/secret-scan.yml` | Deterministic `scripts/check_secrets.py` (regex + high-entropy + forbidden filename checks) runs on staged files and unpushed commits; GitHub Actions runs `gitleaks` + `check_secrets.py` on every push and PR. |
| **3. Cloud Build Step-0 Hard Gate** | `cloudbuild.yaml` | Executes secret scan (`gitleaks` + `check_secrets.py`), config/manifest hygiene check, and `uv run pytest` **before** `docker build` / `docker push`. Secrets are never passed via `Dockerfile` `ENV` or `--build-arg`. |
| **4. Runtime & Telemetry Hygiene** | Secret Manager + Cloud KMS + OTel/Log Scrubbers | `--set-secrets` mounts secrets at runtime to least-privilege SAs; `JsonLogFormatter` and OTel span processors redact `display_name`, emails, `Authorization`, `x-goog-api-key`, and `auth_tokens/...`. |

---

## 3. GCP Service Topology & Verified Baseline (`geminisprints26pnq-4819`, `asia-south1`)

### 3.1 Verified GitHub & GCP Project State
- **GitHub Repository:** `https://github.com/saurunkar/kiddo` (default branch `main`; push/admin access verified via Git Credential Manager). **Kept PUBLIC by decision (`Private: False`):** zero-tolerance public-repo hygiene applies—never commit `google-services.json`, OAuth client secrets, debug/upload keystores (`*.jks`, `*.keystore`), `.env`, internal builder emails/UIDs, or sample tokens. Commit only sanitized `*.example` templates; inject real configs via GCP Secret Manager (`--set-secrets`) or git-ignored local files.
- **GCP Project:** `geminisprints26pnq-4819` (`753201292914`), primary region `asia-south1` (Mumbai), active deploy account `devstar4819@gcplab.me`.
- **Verified Pre-Existing `asia-south1` Resources:**
  - Artifact Registry: `mama-repo` (`DOCKER`, `asia-south1`)
  - GCS Bucket: `gs://mama-assets-geminisprints26pnq-4819` (`ASIA-SOUTH1`)
  - Firestore Native: `(default)` (`asia-south1`, `FIRESTORE_NATIVE`)
  - Secret Manager: `gemini-api-key` (user-managed replication in `asia-south1`)
  - Enabled APIs: `run`, `cloudbuild`, `artifactregistry`, `secretmanager`, `aiplatform`, `firestore`, `storage`, `cloudkms`, **`identitytoolkit`**, **`cloudtasks`**, **`cloudscheduler`**, and **`monitoring`** (`serviceusage.services.enable` available for `apigateway`).
- **CI/CD & Managed-Lab IAM Deployment Pattern (Zero SA JSON Keys):**
  - `iam.workloadIdentityPools.create` and `resourcemanager.projects.setIamPolicy` are denied on `@gcplab.me` in the managed lab org. Therefore, lab deployments use **keyless Cloud Build + authenticated ADC OAuth sessions** (external GitHub OIDC **WIF** applies in customer-owned GCP orgs)—still **zero** service account JSON keys anywhere.
  - Because `753201292914@cloudbuild.gserviceaccount.com` holds `roles/cloudbuild.builds.builder` (not `roles/run.admin`), Cloud Build builds and pushes the immutable `sha256:...` digest to `mama-repo`, and the `run.admin` identity runs `gcloud run deploy --image=.../mama-api@sha256:...`.
  - Bind resource-level IAM directly (`secretmanager.secrets.setIamPolicy` for `secretAccessor` on `gemini-api-key`; `gcloud run services add-iam-policy-binding` for `roles/run.invoker` to `mama-gateway-invoker`).

### 3.2 Two-Plane Identity & Access Architecture (Builder Cloud IAM vs. Customer Identity Platform + Google Authenticator TOTP)

| Security Plane | Identities | Auth Mechanism | Network / Routing Boundary |
|---|---|---|---|
| **Plane A — Builder / Infra IAM** | Operator/Builder identity (`devstar4819@gcplab.me` / admin OIDC) + least-privilege SAs (`mama-gateway-invoker`, `mama-api-sa`, `mama-worker-sa`, `mama-parent-agent-sa`, Cloud Build SA) | **GCP Cloud IAM OIDC only** + explicit Builder subject/email allowlist | `/internal/builder/*` (or isolated admin service) — **never** exposed on customer API Gateway routes. Controls catalog publishing, quota tier overrides, account suspension (`ACTIVE \| SUSPENDED`), global AI spend ceiling, and system health. |
| **Plane B — End-User Identity** | Parents/Guardians only (**`0` GCP Cloud IAM roles**; zero direct `roles/run.invoker`, Firestore, or GCS IAM). Children have **no login accounts or tokens**. | **Identity Platform (`identitytoolkit.googleapis.com`)** primary factor (Android Credential Manager 1-Tap Google Sign-In or verified Email/Password, `aud` checked against `WEB_CLIENT_ID`) **+ Google Authenticator RFC 6238 TOTP** | `Cloud Armor -> API Gateway (asia-south1) -> mama-api`. Every DB/GCS call enforces tenant isolation: `request.family_id == verified_token.family_id`. |

#### Parent Lifecycle with Google Authenticator (RFC 6238 TOTP)
1. **Primary Sign-In:** Parent authenticates via Android Credential Manager (Google Sign-In) or verified Email/Password -> Identity Platform ID token verified server-side.
2. **TOTP Enrollment:** `mama-api` generates a **Cloud KMS envelope-encrypted** 160-bit Base32 TOTP secret (`otpauth://totp/Mama:{masked_email}?secret=...&issuer=Mama&digits=6&period=30`) + **8 single-use Argon2/SHA-256 hashed backup recovery codes**.
3. **Dual Enforcement:** Rotating 6-digit TOTP verifies both **(a) 2FA on sign-in / new device** and **(b) the unbreakable Play Families Parent Gate** unlocking Parent Console actions for a **`15-minute` elevated session (`totp_elevated_until`)**.
4. **Revocation, Rotation & Offboarding:** Parent device session revocation via `tokens_valid_after`, TOTP rotation via backup code + re-auth, Builder suspension (`ACTIVE | SUSPENDED`), and 1-tap cascading DPDP erasure (Identity Platform UID + Firestore + GCS + active live voice tokens).

#### 7 Android / TOTP Auth Challenges & Mandatory Mitigations
| # | Challenge | Mandatory Mitigation |
|---|---|---|
| **1** | **TOTP lacks standalone user identity & recovery** | Anchor identity in Identity Platform (Google Sign-In / Email) + pair RFC 6238 TOTP with **8 single-use hashed backup recovery codes**. |
| **2** | **Same-device QR scan impossibility on Android** (Mama & Google Authenticator on one phone) | Ship a 1-tap **`otpauth://` deep-link button (`ACTION_VIEW`)** + **"Copy Setup Key"** alongside the QR code; persist enrollment state in **`SavedStateHandle`** so app-switching / `onPause` / process death never resets setup. |
| **3** | **6-digit brute-force & 30s window replay** | Enforce **`5 attempts / 15 min` lockout** with exponential backoff **and** persist **`last_verified_totp_step`** transactionally in Firestore so a used code cannot be replayed inside the same `±1` step window. |
| **4** | **Device clock skew (`>30s`)** | Accept **`valid_window=1` (`±30s`)** server-side and return server UTC header so Android warns parents whenever phone clock drift exceeds `60s`. |
| **5** | **OAuth SHA-1 / `serverClientId` mismatch (`Developer Error 10`)** | Register debug, upload, and Google Play App Signing SHA-1/SHA-256 fingerprints in GCP OAuth, validate JWT `aud` against `WEB_CLIENT_ID`, and keep `google-services.json` strictly out of public Git. |
| **6** | **1-hour JWT expiry vs. 6-month offline child play** | Decouple Child Play Mode completely from Parent JWTs (local Evergreen + monotonic `TimerLedger` run offline without tokens). Keep an **Android Keystore-sealed TOTP verifier** on-device so offline Parent Gate still works for local timer settings. |
| **7** | **Cloud / Lab MFA portability** | Implement server-side KMS-encrypted RFC 6238 TOTP verification directly in `mama-api` layered over Identity Platform primary auth—identical behavior across `geminisprints26pnq-4819` lab and customer orgs with full replay/lockout control. |

### 3.3 Cloud Run Services (Gen2, `asia-south1`, `--no-allow-unauthenticated`)

| Service | Ingress & Identity | Responsibilities |
|---|---|---|
| `mama-api` | Gateway/Internal (`mama-api-sa`) | Parent control plane, Identity Platform + KMS RFC 6238 TOTP 2FA/Gate, `ConsentReceiptV1`, multi-child `ChildProfileV1` CRUD (CMEK `display_name`), 4-tier rate limiter + `UsageQuotaLedgerV1`, transactional per-child `TimerLedger`, signed GCS upload/download URLs, constrained `gemini-4-live` ephemeral token minter, DPDP cascading wipe, plus IAM-OIDC-isolated `/internal/builder/*` admin routes. |
| `mama-curriculum-worker` | `--ingress=internal` (`mama-worker-sa`) | Cloud Tasks consumer for EXIF-stripped book ingestion (`ConceptCardV1`), ADK-Python overnight `pack-planner`, 5-modality media synthesis (sprites, animations, short videos, TTS, music), and Evergreen 540-pack factory runs. |
| `mama-parent-agent` | `--ingress=internal` (`mama-parent-agent-sa`) | Isolated A2A validator over HTTPS/OIDC enforcing deterministic schema, anti-verbatim n-gram, age `4/5/6`, cultural/language safety, visual/keyframe/lyric/loudness (`-16 LUFS`), and PII leak checks + `gemini-decision-2` calibrated rubric -> `APPROVED \| QUARANTINED \| REJECTED`. |

All Cloud Run services deploy with `--execution-environment=gen2`, non-root user, `/healthz`, structured JSON stdout logs, `--concurrency=80`, `--timeout=300`, bounded `--max-instances`, Secret Manager bindings, and digest-pinned images (`sha256:...`).

### 3.4 Storage, Data & Messaging (`asia-south1`, Cloud KMS CMEK)
- **Firestore (Native Mode, `(default)`, `asia-south1`, CMEK where policy permits):**
  - Collections: `families`, `children` (CMEK/encrypted `display_name`), `consents`, `totp_enrollments`, `parent_sessions`, `usage_quotas`, `rate_limit_buckets`, `telemetry_events` (opaque IDs only, TTL), `timer_ledgers` (keyed by `{family_id}_{child_id}_{date_ist}`), `daily_packs`, `concept_cards` (**Firestore TTL policy** on `expires_at`), `parent_audit_events`.
- **Cloud Storage (`asia-south1`, uniform bucket-level access, public access prevention enforced, CMEK):**
  - Verified bucket **`gs://mama-assets-geminisprints26pnq-4819`** (or split dedicated buckets when org KMS policy allows) organized with strict prefix isolation:
    - `evergreen/` (`mama-evergreen-catalog`): Immutable, content-addressed **540 `DailyPackV1` manifests** (`180 days × Ages 4, 5, 6`), shared SVG/WebP sprite atlas, Lottie/SVG animation rigs, `360p`/`720p` micro-videos, multilingual TTS banks, and `lyria` music/rhyme tracks indexed by `sha256`.
    - `uploads-quarantine/` (`mama-family-uploads-quarantine`): Short-TTL (**24-hour lifecycle delete rule**) raw parent uploads awaiting EXIF stripping & concept extraction; hard-deleted on DPDP erasure.
    - `family-packs/` (`mama-family-packs`): Approved custom per-child packs and optional personalized name/greeting clips.
- **Async Orchestration:** Cloud Tasks + Cloud Scheduler (`asia-south1`) with idempotency keys for overnight pack generation and DPDP cleanup verification.
- **Observability:** Cloud Logging (JSON stdout), Cloud Trace (W3C `traceparent`), Cloud Monitoring (burn-rate, quota, `429`-spike, auth/TOTP anomaly, quarantine-spike, and error alerts), PII-scrubbed.
- **CI/CD & Registry:** Cloud Build + Artifact Registry (`mama-repo`, `asia-south1`, vulnerability/container scanning).

### 3.5 Universal 4-Tier Rate Limiting, Per-User Quotas & Compliant Tracking
- **Zero Ad-Tracking Guarantee:** Zero `AD_ID`/AAID, zero ad SDKs, zero third-party child analytics SDKs, zero `display_name`/audio in logs or telemetry. All metering uses opaque `family_id` and `child_id` only.
- **Tier 1 — Perimeter / IP (`Cloud Armor`):** Sliding-window IP limits (`60 req/min/IP` general, `10 req/min/IP` on `/v1/auth/*`), OWASP WAF rules, and max request body size.
- **Tier 2 — Edge Gateway & Compute Ceiling (`API Gateway` + `Cloud Run`):** Route-level API Gateway quotas + bounded Cloud Run `--max-instances` capping worst-case infrastructure spend.
- **Tier 3 — Authenticated Per-Principal Token-Bucket Rate Limiter (`mama-api`):** Keyed strictly on verified JWT `family_id` / `child_id` (or Builder IAM principal), returning **`HTTP 429`** + `Retry-After` + `X-RateLimit-*` headers:
  - `/v1/auth/totp/verify`: `5 req / 15 min / family_id` (+ exponential lockout)
  - `/v1/voice/live-token`: `6 req / 15 min / child_id` (max `1` concurrent active stream, token TTL `<= min(remaining_timer_sec, 300s)`)
  - `/v1/books/upload-url`: `3 req / hr` & `5 req / day / family_id`
  - `/v1/timer/heartbeat`: `4 req / min / child_id`
  - `/v1/parent/*` & `/v1/packs/*`: `30 req / min / family_id`
  - `/internal/builder/*`: `30 req / min / builder_principal`
- **Tier 4 — Per-Family Quota Ledger (`UsageQuotaLedgerV1`) & Global AI Spend Circuit-Breaker:**
  - Transactional plan-tier checks (`FREE | STANDARD | PREMIUM` + Builder overrides) *before* invoking paid APIs: `live_voice_sec_used` (daily/monthly), `book_uploads_today/month`, `book_pages_processed` (e.g., max `3 uploads/day`, `30 pages/PDF`, `15 MB/file`), `custom_packs_generated_today` (`1` overnight/child + max `2` manual regenerations/day), `tts_chars_used`, and `estimated_ai_cost_micros`.
  - **Global Daily AI Spend Circuit-Breaker:** Automatically degrades cloud generation and `gemini-4-live` calls to cached 540-pack Evergreen + offline TTS if daily project AI spend exceeds the Builder ceiling, firing a Cloud Monitoring alert.
- **Dual-Surface First-Party Tracking (`TelemetryEventV1`):**
  - *Parent Console:* Per-child daily minutes (`consumed_sec`), `curriculum_day_index`, module practice counts, language mix, and remaining quotas.
  - *Builder Dashboard (`/internal/builder/metrics` + Cloud Monitoring):* DAU/MAU active `family_id` count, quota utilization, `gemini-4-live` concurrent streams & duration, `429` rate-limit hits, auth/TOTP failure anomalies, and global AI cost burn.

---

## 4. Gemini Model & SDK Matrix — All 5 Content Modalities (`google-genai >= 3.8.0`)

Legacy models (`gemini-2.5-*`, `gemini-2.0-*`, `gemini-1.5-*`, and retired **`lyria-realtime-exp`**) and the deprecated `google-generativeai` SDK are **strictly prohibited**.

| Workload / Modality | Model | API Surface & Auth | Key Constraints & Config |
|---|---|---|---|
| **Live Multilingual Voice (`VOICE_TURN`)** | **`gemini-4-live`** | `BidiGenerateContent` / `BidiGenerateContentConstrained` WS (`http_options={"api_version": "v1beta"}`) | Supports **70+ languages** + Indian code-mixing (**English, Hindi, Marathi, Tamil, Telugu, Hinglish, Tinglish, Tanglish, Minglish**). `mama-api` mints short-lived constrained ephemeral tokens via `POST /v1beta/auth_tokens` with locked `bidiGenerateContentSetup` (`expire_time <= remaining_timer_sec`) connecting to `BidiGenerateContentConstrained` (or server WS guard). **History seeding** (`setup.history_config` / `send_client_content`) injects child `display_name`, `age_years`, scene goals, and code-mix rules. **UPPERCASE** `thinking_level="MINIMAL"` (or `"LOW"` with `behavior="NON_BLOCKING"` tools and `server_content.interaction_status` tracking). Read `output_audio_transcription` (never `response.text`). Discard `<= 4`-byte leading zero 24 kHz PCM chunks. **Omit `SessionResumptionConfig`** for Zero Data Retention (ZDR). |
| **Offline / Pack TTS** | **`gemini-3.8-flash-tts`** / **`gemini-3.8-flash-lite-tts`** | `v1beta`, `store=False` | Generates cached multilingual Mama prompts & reusable greeting stems (`en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, `minglish`). |
| **2D Touch Sprites, Stickers & Animation Layers** | **`gemini-nano-banana-3`** / **`gemini-nano-banana-2.1`** | `v1beta`, `store=False` | Native transparency PNG, **`image_config.task="svg_layering"`**, and keyframe sprite sheets feeding **Lottie / Compose Canvas** animation rigs (Mama viseme lip-sync, `trace` stroke paths, `cause_effect` motion sprites); deduplicated in shared atlas. |
| **Short Educational Micro-Videos (`3s–15s`)** | **`gemini-omni-1.2-flash`** | Interactions API (`v1beta`, `store=False`) | Text-to-video, first-frame-to-video, first-and-last-frame transitions (`3s–10s`), and reference-image guided consistent character clips (up to 6 reference images). Exported via `ffmpeg` as **`360p`** compact H.264/WebM (local offline bundle) and **`720p`** (GCS rolling Wi-Fi cache), loudness-normalized to **`-16 LUFS`**. Strictly action-triggered (`autoplay=False`). |
| **Original Music, Rhymes & Wind-Down Lullaby** | **`lyria-4`** + **`lyria-3-clip-preview`** / **`lyria-3.5`** | `v1beta` (`http_options={"api_version": "v1beta"}`) | `lyria-4` (`48 kHz` stereo MP3/WAV; **purely instrumental** style refs only—never vocal uploads; SynthID + C2PA provenance preserved) generates original 45s–120s phonics/counting/habit rhymes & single-stem edits. `lyria-3-clip-preview` / `lyria-3.5` (`30s` `44.1 kHz` loops) generates gentle Indian tabla/bansuri/marimba rhythm beds for `pattern_mat`/`number_grab` and the calm `cap - 2m` **Soft-Wrap Lullaby**. Normalized to **`-16 LUFS`**. *(Never use retired `lyria-realtime-exp`.)* |
| **Pack Planning & Book OCR** | **`gemini-helium`** / **`gemini-4-neon`** | Vertex AI ADC (`vertexai=True`, `store=False`) | Structured JSON outputs, bounded retries/tool calls via ADK-Python. |
| **Parent Agent Rubric** | **`gemini-decision-2`** | `client.decisions.create` (`v1beta`, `store=False`) | Calibrated yes/no, choice, and multimodal rubric scoring (`confidence` in `[0.0, 1.0]`) paired with deterministic code checks. |
| **Concept Embeddings** | **`gemini-embedding-2`** | `embed_content` | TTL-scoped concept similarity inside `asia-south1`. |

> **Client Key Safety:** `GEMINI_API_KEY` never leaves GCP Secret Manager / Cloud Run memory. Constrained `gemini-4-live` ephemeral tokens are scoped to a single child turn window and revoked/expired at `TimerLedger` cap.

---

## 5. Dual Local + GCS 6-Month Evergreen Storage Architecture

1. **Local On-Device Bundle (Android Play Asset Delivery — `install-time` pack):**
   - Compressed SQLite/JSON catalog containing all **540 `DailyPackV1` manifests** (`180 days × Ages 4, 5, 6`), `{{CHILD_NAME}}` template slots (hydrated locally with `ChildProfileV1.display_name`), shared vector/WebP sprite atlas, **Lottie/SVG animation rigs**, **core `lyria` music loops & SFX** (including the `cap - 2m` lullaby), core TTS prompts, compact **`360p` micro-videos**, and `sha256` manifest.
   - Guarantees **6 full months of offline daily sessions** from Day 0 with zero downloads and zero parent uploads.
2. **GCS Bucket Mirror (`gs://mama-assets-geminisprints26pnq-4819/evergreen/`, `asia-south1`):**
   - Full mirror of all 540 packs, `EvergreenCatalogManifestV1`, **`720p` micro-videos**, plus complete per-language TTS voice bundles & full `lyria-4` rhyme tracks across `en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, and `minglish`.
   - Android syncs a **rolling 14–30 day Wi-Fi cache** matching each sibling's `preferred_languages`, verifying `sha256` before activation.

---

## 6. Core Data Contracts (`contracts/` — Pydantic `extra="forbid"` + JSON Schema + Kotlin `@Serializable`)

All Python models export JSON Schemas via `export_json_schemas()` and enforce exact parity with `contracts/kotlin/MamaContracts.kt` (`lastMonotonicMs: Long`, `maxSec: 1..180`, `capMinutes: 1..30`, and module-list consistency).

1. **`ConsentReceiptV1` & `FamilySettingsV1`**
   - `family_id`, `consent_version`, `accepted_at`, `vpc_method`, `allow_real_name`, `allow_book_uploads`, `allow_live_voice`, `grievance_ref`, `revoked_at`.
2. **`ChildProfileV1`**
   - `child_id` (opaque UUID), `family_id`, `display_name` (CMEK/encrypted at rest; redacted from logs/traces/audit), `age_years` (`4 | 5 | 6`), `avatar_id`, `preferred_languages: list[LanguageTag]`, `cap_minutes` (`1..30`, default `15`), `enabled_modules: list[ModuleId]`, `curriculum_day_index` (`1..180+`), `created_at`.
3. **`DailyPackV1` & `PackScene`**
   - `pack_id`, `date_ist` (or `day_index` for Evergreen), `age_years` (`4 | 5 | 6`), `source_tier` (`evergreen | personalized`), `cap_minutes` (`1..30`), `modules_used[]`, `scenes[]`, `scene_verdicts: list[ParentAuditEvent]`, `parent_agent_verdict`.
   - Each `PackScene` includes:
     - `scene_id`, `module`, `interaction`, `mama_prompt_template` (supports `{{CHILD_NAME}}`), `max_sec` (`<= 90` Age 4, `<= 120` Age 5, `<= 180` Age 6), `wrap_safe: bool`.
     - Discriminated `interaction_spec`: `TapSpec | DragDropSpec | SortSpec | TraceSpec | VoiceTurnSpec` (target IDs, drop zones, gentle-retry cues, language register hints).
     - Multimodal cues: `animation_cue`, `music_cue`, `video_cue` (strictly enforcing **`autoplay: Literal[False] = False`** invariant).
     - `assets: list[AssetRef]` (`asset_id`, `asset_kind: sprite_image | layered_svg | lottie_anim | micro_video | tts_audio | music_track | sfx`, `duration_ms`, `resolution`, `loudness_lufs`, `sha256`, `mime_type`, `byte_size`, `local_bundle_path | signed_url_key` — never raw `gs://` paths exposed to untrusted clients).
     - `concept_card_ids: list[str]`.
4. **`EvergreenCatalogManifestV1`**
   - `catalog_version`, `generated_at`, `pack_count` (`>= 540`), `supported_languages[]`, `modalities_included[]`, `entries[]` (`pack_id`, `age_years`, `day_index`, `theme_id`, `sha256`, `byte_size`).
5. **`TimerLedger`**
   - `family_id`, `child_id`, `date_ist`, `cap_minutes` (`1..30`), `consumed_sec` (`>= 0`), `last_monotonic_ms` (Python `int` / Kotlin **`Long`**), `boot_id: str` (distinguishes legitimate device reboot from clock rollback), `lock_state` (`ACTIVE | SOFT_WRAP | LOCKED`), `override_count` (`>= 0`).
6. **`ConceptCardV1` & `BookIngestionJobV1`**
   - `card_id`, `family_id`, `job_id`, `objects[]`, `phonics_cues[]`, `counting_motifs[]`, `source_ngram_hashes[]` (enables deterministic anti-verbatim checks after raw book deletion), `expires_at` (Firestore TTL), `status`.
7. **`ParentAuditEvent` & `A2AParentGateTaskV1`**
   - `ParentAuditEvent`: `artifact_id` (opaque ID, zero PII), `verdict` (`APPROVED | QUARANTINED | REJECTED`), `reasons[]`, `confidence` (`0.0..1.0`), `reviewed_by_parent_at`.
   - `A2AParentGateTaskV1`: typed HTTPS/OIDC A2A envelope carrying candidate `DailyPackV1` scenes, multimodal `AssetRef` metadata (keyframes, transcript/lyrics, `duration_ms`, `loudness_lufs`), `source_ngram_hashes[]`, and returning per-scene + pack-level `ParentAuditEvent[]`.
8. **`ParentAuthSessionV1` & `TotpEnrollmentV1`**
   - `TotpEnrollmentV1`: `family_id`, `kms_wrapped_secret`, `last_verified_totp_step` (replay prevention), `hashed_backup_codes[]` (8 single-use Argon2/SHA-256 digests), `failed_attempts`, `locked_until`, `enrolled_at`, `status` (`PENDING | ACTIVE | REVOKED`).
   - `ParentAuthSessionV1`: `family_id`, `session_id`, `device_label`, `account_status` (`ACTIVE | SUSPENDED`), `tokens_valid_after`, `totp_elevated_until` (`15m` Parent Gate window), `revoked_at`.
9. **`UsageQuotaLedgerV1`, `RateLimitPolicyV1` & `TelemetryEventV1`**
   - `UsageQuotaLedgerV1`: `family_id`, `plan_tier` (`FREE | STANDARD | PREMIUM`), `period_date_ist`, `live_voice_sec_used`, `book_uploads_today`, `book_pages_processed`, `custom_packs_generated_today`, `tts_chars_used`, `estimated_ai_cost_micros`, `builder_override_limits`.
   - `RateLimitPolicyV1`: per-route token-bucket thresholds (`limit`, `window_sec`, `lockout_sec`, `max_concurrent`).
   - `TelemetryEventV1`: opaque `family_id`, optional `child_id`, `event_type` (session progress, quota hit, `429`, auth anomaly, AI cost), `timestamp_utc`, `metadata` (**strictly zero `AD_ID`, zero `display_name`, zero audio/transcript PII**).

---

## 7. Security, Privacy, Upload Abuse & Compliance Controls
- **Upload Quotas & Sanitization:** Max PDF page count, max file size, daily per-family upload cap, magic-byte MIME check, PDF bomb/decompression guard, EXIF/metadata stripping **before** persistence.
- **DPDP Cascading Erasure:** Authenticated delete endpoint purges Firestore docs (`children`, `timer_ledgers`, `daily_packs`, `concept_cards`, `consents`), revokes active `gemini-4-live` tokens, and deletes GCS quarantine/family-pack objects.
- **Android Client Hygiene:** Isolated Parent vs. Child activities/nav graphs, Play Families Parent Gate, zero `AD_ID`/AAID or ad SDKs, `RECORD_AUDIO` requested and active **only** during `VOICE_TURN`, Keystore-encrypted local `ChildProfileV1`.
- **CI/CD Contract Parity:** Python unit tests, JSON Schema export diff check, and Kotlin serialization/parity tests execute before Phase 4/5 client builds and inside Cloud Build.
