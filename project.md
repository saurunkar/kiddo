# PROJECT.md — Mama (Ages 4–6 Edutainment, India / Play Store)

## 1. Objective & Product Invariants
Build **Mama**, a voice- and touch-first early education app for children aged **4–6** in India, engineered for production deployment on **GCP Cloud Run (`asia-south1`)**, **Google Play Families** compliance, and **India DPDP Act 2023** alignment.

- **Security Is Prime (Public Repo Safe, Zero Secrets):** Zero service account JSON keys; zero API keys, `.env` files, `google-services.json`, or keystores in Git, Docker images, Cloud Build tarballs, or APKs. Enforced across 4 layers (`.gitignore`/`.dockerignore`/`.gcloudignore`, `scripts/check_secrets.py` + Git hooks, GitHub Actions `gitleaks`, and Cloud Build Step-0 hard gate). Keyless Cloud Build / ADC OAuth in the managed lab `geminisprints26pnq-4819` (external GitHub OIDC WIF pool in customer-owned GCP orgs). GitHub remote `https://github.com/saurunkar/kiddo` (`main` branch) is kept **public** intentionally with template-only client configs (`*.example`).
- **Strict Two-Plane IAM Separation:** **Plane A (Builder/Infra)** uses GCP Cloud IAM OIDC only (`/internal/builder/*`, never on customer API Gateway). **Plane B (End-User/Parent)** assigns **`0` GCP IAM roles**; parents authenticate via **Identity Platform (`identitytoolkit.googleapis.com`) + Google Authenticator (RFC 6238 TOTP)** acting as both 2FA and the unbreakable Play Families Parent Gate (`15m` elevated window, replay/lockout guarded, Keystore-sealed offline fallback).
- **Quotas, Compliant Tracking & 4-Tier Rate Limiting:** Zero `AD_ID`, zero ad SDKs, zero third-party child analytics SDKs. First-party opaque-ID metering (`UsageQuotaLedgerV1`, `TelemetryEventV1`) + 4-tier rate limiting (`Cloud Armor` IP -> `API Gateway`/Cloud Run ceiling -> per-`family_id`/`child_id`/builder token bucket returning **`HTTP 429`** -> **Global Daily AI Spend Circuit-Breaker**).
- **Multi-Child Profiles (Real Names & Age-Tailored Content):** Up to `5` child profiles per family account. Each stores `display_name` (CMEK/encrypted at rest; **strictly redacted** from logs, traces, audits, and GCS paths), `age_years` (`4 | 5 | 6`), `avatar_id`, `preferred_languages`, independent daily cap (`1..30m`, default `15m`), module toggles, and `curriculum_day_index` (`1..180+`). Zero child login flows.
- **6-Month Out-of-the-Box Guarantee (All 5 Modalities, Local + GCS):** Ships in v1 with **540 `APPROVED` `DailyPackV1` packs** (`180+ days × Ages 4, 5, 6` / `3,600+` interactive scenes) across **5 content studios**—2D sprites/layered SVGs (`gemini-nano-banana-3` / `2.1`), **Lottie/SVG animations** (Mama lip-sync & stroke guides), **bounded `3s–15s` micro-videos** (`gemini-omni-1.2-flash`, `autoplay=False`), **interactive voice & TTS** (`gemini-4-live` + `gemini-3.8-flash-tts`), and **original music, rhymes & wind-down lullabies** (`lyria-4` + `lyria-3-clip-preview` / `lyria-3.5`)—stored **both locally on-device** (Play Asset Delivery `install-time` pack, `360p` compact profile) **and mirrored in `gs://mama-assets-geminisprints26pnq-4819/evergreen/` (`asia-south1`)** with rolling Wi-Fi `720p`/multilingual sync.
- **Multilingual & Indian Code-Mixed Live Voice (`gemini-4-live`):** Matches and mirrors spoken English (`en-IN`), Hindi (`hi-IN`), Marathi (`mr-IN`), Tamil (`ta-IN`), Telugu (`te-IN`), **Hinglish**, **Tinglish/Teluglish**, **Tanglish**, and **Minglish** over `BidiGenerateContentConstrained` (`v1beta`, constrained ephemeral tokens, ZDR without `SessionResumptionConfig`), with pre-rendered `gemini-3.8-flash-tts` offline fallback.
- **Zero-Hook Session Restraint:** Default **15-minute** daily cap per child; parent slider **1–30 minutes** (hard ceiling `30`). Soft wrap at `cap - 2m` (`wrap_safe` scenes); hard lock + completion stamp at `cap`. Monotonic clock + `boot_id` + transactional Firestore `TimerLedger`. No streaks, loot boxes, autoplay queues, or child extension prompts.
- **Built-In Module Catalog (8 Modules, Toggleable Per Child):**
  1. `phonics_echo` — letter/syllable touch + voice echo
  2. `number_grab` — counting, grouping, more/less
  3. `sort_classify` — size, color, Indian everyday objects
  4. `cause_effect` — pour, float, mix, weather reactions
  5. `story_sequence` — 3-panel drag-and-tell with Mama
  6. `pattern_mat` — AB/ABB/AAB visual completion
  7. `habits_emotion` — sharing, listening, daily routines
  8. `book_scavenger` — tactile recreation of uploaded book motifs (or Evergreen picture motifs when no books are uploaded)
- **Parent Agent Gate:** 100% of generated scenes and assets (Evergreen and personalized) must pass the A2A **Parent Agent** (`APPROVED | QUARANTINED | REJECTED` + `reasons[]` + `confidence`) before entering any pack. Borderline items route to a 1-tap parent review queue; unavailable/quarantined custom packs fall back cleanly to the 180-day Evergreen Bank.

## 2. Monorepo & Reference Skills Layout (`C:\Users\HP\Desktop\antiG`)
- `WORK_Repos/` *(read-only reference checkouts; never commit edits)*:
  - `adk-python`, `python-genai`, `a2a`, `agent-starter-pack`, `genkit`, `cookbook`, `gemini-skills`, `skills`
- `AGENTS.md` & `.agent/rules/` — workspace-wide WIF, Docker, Cloud Run, timer, IP, Parent Gate, and Play Families/DPDP rules
- `.agent/skills/` — project-specific Antigravity skills derived from `WORK_Repos/`
- `Educator/` — independent Git root containing `PRD.md`, `TRD.md`, `PLAN.md`, `contracts/`, `src/`, `tests/`, `Dockerfile`, and `cloudbuild.yaml`.

## 3. Target GCP Architecture (`geminisprints26pnq-4819`, `asia-south1`)
1. **Android Client (Kotlin / Jetpack Compose):** Isolated Child Launcher (avatar cards) vs. Play Families Parent Gate + Parent Console; local 180-day Evergreen bundle (`install-time`); Lottie/SVG animation player, bounded `ExoPlayer`/`Media3` micro-video player (`autoplay=False`), music/rhyme mixer with voice ducking; rolling Wi-Fi GCS cache (`720p` + voice/rhymes); `gemini-4-live` online + TTS/VAD offline fallback; zero `AD_ID`/ad SDKs; mic strictly scoped to `VOICE_TURN`.
2. **Edge Ingress (`GCP API Gateway` + `Cloud Armor`):** Validates Parent Firebase Auth / Identity Platform JWTs, enforces rate limits/WAF, invokes private `mama-api` via `mama-gateway-invoker` SA (resource-level `roles/run.invoker`).
3. **`mama-api` (Cloud Run Gen2, `--no-allow-unauthenticated`):** Parent control plane, `ConsentReceiptV1`, multi-child `ChildProfileV1` CRUD, transactional per-child `TimerLedger`, signed GCS URLs, constrained `gemini-4-live` token minter, 1-tap quarantine review, DPDP cascading wipe.
4. **`mama-curriculum-worker` (Cloud Run Gen2, `--ingress=internal`):** Cloud Tasks consumer for EXIF-stripped book ingestion (`ConceptCardV1` + `source_ngram_hashes[]`), ADK-Python pack planning (`gemini-helium` / `gemini-4-neon`), Evergreen 540-pack factory, and 5-modality media studio (`gemini-nano-banana-3`/`2.1`, Lottie/SVG rigs, `gemini-omni-1.2-flash`, `gemini-3.8-flash-tts`, `lyria-4`/`lyria-3-clip-preview`).
5. **`mama-parent-agent` (Cloud Run Gen2, `--ingress=internal`, A2A HTTPS/OIDC):** Deterministic schema + anti-verbatim + `autoplay=False` + loudness (`<= -16 LUFS`) + PII + age-band checks paired with `gemini-decision-2` calibrated multimodal rubric scoring.
6. **Verified `asia-south1` Data & Storage Baseline:** Artifact Registry **`mama-repo`**, Firestore Native **`(default)`** (TTL policy on `concept_cards`), GCS bucket **`gs://mama-assets-geminisprints26pnq-4819`** (`evergreen/`, `uploads-quarantine/` `24h` TTL, `family-packs/`), and Secret Manager **`gemini-api-key`** (`asia-south1` replication).

## 4. Core Contracts (Phase 0 — 9 Groups, Pydantic `extra="forbid"`, JSON Schema, Kotlin `@Serializable`)
- `ConsentReceiptV1` & `FamilySettingsV1`
- `ChildProfileV1` (`child_id`, `family_id`, CMEK/encrypted `display_name`, `age_years: 4|5|6`, `avatar_id`, `preferred_languages[]`, `cap_minutes: 1..30`, `enabled_modules[]`, `curriculum_day_index`)
- `DailyPackV1` & `PackScene` (discriminated `interaction_spec`, multimodal `AssetRef` with `asset_kind`, `duration_ms`, `resolution`, `loudness_lufs`, `sha256`, `animation_cue`, `music_cue`, `video_cue` with `autoplay=False`, `wrap_safe`, `scene_verdicts[]`, `parent_agent_verdict`)
- `EvergreenCatalogManifestV1` (`>= 540` packs, `modalities_included[]`, `sha256` manifest)
- `TimerLedger` (`family_id`, `child_id`, `date_ist`, `cap_minutes`, `consumed_sec`, `last_monotonic_ms: int / Kotlin Long`, `boot_id`, `lock_state`, `override_count`)
- `ConceptCardV1` & `BookIngestionJobV1` (`source_ngram_hashes[]`, `expires_at` TTL)
- `ParentAuditEvent` & `A2AParentGateTaskV1`
- `ParentAuthSessionV1` & `TotpEnrollmentV1` (KMS-wrapped RFC 6238 secret, `last_verified_totp_step`, 8 hashed backup codes, `totp_elevated_until`, `tokens_valid_after`, `ACTIVE | SUSPENDED`)
- `UsageQuotaLedgerV1`, `RateLimitPolicyV1` & `TelemetryEventV1` (plan-tier quotas, `HTTP 429` policies, opaque-ID operational metering, Global AI Spend Circuit-Breaker)

## 5. Canonical Build Sequence (Matches `PLAN.md`)
- **Phase 0:** Secret-Zero Guardrails, Contracts v2 & GCP Baseline (`security-guardrails`, `contracts`, `gcp-infra`)
- **Phase 1:** Two-Plane Auth (Identity Platform + Google Authenticator TOTP), Quotas, Rate Limiting & Per-Child Timer Core (`parent-auth-totp-api`, `builder-admin-api`, `quota-ratelimit-engine`, `multi-child-profiles`, `timer-ledger`)
- **Phase 2:** Parent Agent A2A Gate & 1-Tap Review Queue (`parent-agent`, `review-queue-api`)
- **Phase 3:** 6-Month Evergreen Content Bank — 5-Modality Studio (540 Packs, Ages 4–6, Multilingual — Local + GCS) (`evergreen-factory`, `media-catalog`, `catalog-packager`)
- **Phase 4:** Book Ingestion Worker & Personalized Overnight Pack Planner (`book-ingest-worker`, `pack-planner`)
- **Phase 5:** `gemini-4-live` Multilingual Voice Gateway & Android Child/Parent Client (`live-voice-gateway`, `android-app`)
- **Phase 6:** Security, Play Store Families Audit & `asia-south1` Production Launch (`release-hardening`)
