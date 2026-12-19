# PRD — Mama (Ages 4–6 Early Education App, India / Play Store)

## 1. Product Summary & Core Promise
Mama is a voice- and touch-first early education app for children aged **4–6** in India. It pairs warm, multilingual **"Mama"** turn-taking with tactile micro-activities (tap, drag-and-drop, sort, trace, and voice turn), enforces a strict anti-addiction daily session cap (default **15 minutes**, parent ceiling **30 minutes**), and runs offline-first out of the box.

- **6-Month Out-of-the-Box Guarantee:** Version 1 ships with **180+ days of structured daily sessions per age band (Ages 4, 5, and 6 = 540 unique packs / 3,600+ interactive scenes)**. This entire Evergreen Curriculum Bank is stored **both locally on-device** (100% offline-ready from Day 0 with zero parent uploads and zero internet required) **and in a CMEK-encrypted GCP Cloud Storage bucket (`asia-south1`)** for integrity-verified delta updates and rolling multilingual voice/asset sync.
- **Target Distribution:** Google Play Store (**Designed for Families**), `asia-south1` GCP data residency, India **DPDP Act 2023** aligned.

## 2. Target Audience, Two-Plane IAM & Operator Model
- **Primary Child Cohort:** Ages **4, 5, and 6** in India, supporting English, Hindi, Marathi, Tamil, Telugu, and natural Indian code-mixed speech (**Hinglish, Tinglish/Teluglish, Tanglish, Minglish**).
- **Plane A — Builder / Operator (GCP Cloud IAM Only):** Platform administrators managing infrastructure, catalog publishing, quota tier overrides, account suspensions, and global AI cost ceilings. Completely isolated from end-user login routes.
- **Plane B — End-User Operator (Parent/Guardian, Zero GCP IAM):** Sole authenticated app account holder via **Identity Platform + Google Authenticator (RFC 6238 TOTP)**. **Zero child login flows** and **zero GCP IAM bindings** assigned to any parent or end-user.
- **Shared Household Reality:** One parent account supports multiple siblings sharing a phone or tablet without mixing progress, timers, names, or age difficulty.

## 3. Core Product Requirements

### 3.1 Multi-Child Profiles (Real Names & Age-Tailored Content)
- Parents can create and manage **`1..5` child profiles** per family account inside the Parent Console.
- Each profile stores:
  - `display_name`: the child's **real first/preferred name** (so Mama greets and encourages them warmly by name).
  - `age_years`: **`4` | `5` | `6`** (selects age-banded curriculum complexity, vocabulary, pacing, and per-scene duration ceiling: **`<= 90s` Age 4 Foundation**, **`<= 120s` Age 5 Explorer**, **`<= 180s` Age 6 Builder**).
  - `avatar_id`: child-friendly local avatar card for zero-login launcher switching.
  - `preferred_languages`: ordered list of language/code-mix tags (e.g., `en-IN`, `hinglish`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `tinglish`, `tanglish`, `minglish`).
  - `cap_minutes`: independent daily session cap **`1..30` min** (default **`15` min**).
  - `enabled_modules`: independent module toggles across the 8 built-in learning modules.
  - `curriculum_day_index`: independent **`1..180+`** progression cursor so each sibling moves at their own pace.
- **Strict Child PII Boundary:**
  - Profile creation, edits, and deletions require Parent Auth + on-device Play Families Parent Gate + DPDP Verifiable Parental Consent (`ConsentReceiptV1`).
  - `display_name` is encrypted at rest (Cloud KMS CMEK in Firestore; Android Keystore on-device) and **strictly prohibited** in application logs, OpenTelemetry traces, analytics, GCS object paths, and `ParentAuditEvent` records (which reference opaque `child_id` and `family_id` only).

### 3.2 Multilingual & Indian Code-Mixed Live Voice (`gemini-4-live`)
- Live interactive voice turns (`VOICE_TURN`) are powered by **`gemini-4-live`**, dynamically matching and mirroring the child's spoken language and natural code-mixing across:
  - **English (`en-IN`)**, **Hindi (`hi-IN`)**, **Marathi (`mr-IN`)**, **Tamil (`ta-IN`)**, **Telugu (`te-IN`)**
  - **Hinglish** (Hindi + English), **Tinglish / Teluglish** (Telugu + English), **Tanglish** (Tamil + English), **Minglish** (Marathi + English)
  - Extensible to additional Indian languages via `gemini-4-live`'s 70+ language support.
- **Two-Tier Voice Reliability:**
  - **Online Live Mode:** `gemini-4-live` bidirectional turn-taking seeded with the child's `display_name`, `age_years`, preferred language/code-mix register, and current scene goal. Microphone capture is strictly scoped to active Mama turn-taking and hard-stops when the daily timer hits `cap`.
  - **Offline / Low-Connectivity Fallback:** Pre-rendered warm Mama TTS prompts and encouragements (`gemini-3.8-flash-tts`) bundled locally + cached in rolling Wi-Fi packs, paired with on-device VAD / gentle touch progression so the **6-month offline guarantee never stalls**.

### 3.3 Zero-Hook Session Restraint (Per Child)
- Default daily cap: **`15` minutes per child**; parent-configurable slider: **`1–30` minutes** (hard ceiling **`30`**).
- **Soft Wrap (`cap - 2m`):** Mama finishes only `wrap_safe` scene boundaries warmly and never starts a new multi-step activity.
- **Hard Lock (`cap`):** Ends play immediately with a calm completion stamp and friendly goodbye (no streaks, loot boxes, autoplay queues, countdown anxiety, or "one more round" prompts).
- **Pause & Interruption Semantics:** Backgrounding the app, incoming calls, or screen-off auto-pauses the active timer; force-close or device reboot cannot reset consumed time (enforced via monotonic clock + `boot_id` + transactional Firestore `TimerLedger`).
- **Override Accounting:** Only an authenticated parent (passing the Parent Gate) may adjust today's cap (within `1..30`); same-day adjustments increment `override_count` for parent transparency.

### 3.4 Curriculum Architecture: 6-Month Evergreen Bank + Optional Book Uploads
- **8 Built-In Learning Modules:**
  1. `phonics_echo` — letter, sound, and syllable touch + voice echo
  2. `number_grab` — counting, grouping, more/less, early number sense
  3. `sort_classify` — size, color, shape, and everyday Indian objects
  4. `cause_effect` — pour, float, mix, weather, and nature reactions
  5. `story_sequence` — 3-panel drag-and-tell with Mama
  6. `pattern_mat` — AB / ABB / AAB visual completion
  7. `habits_emotion` — sharing, listening, empathy, and daily routines
  8. `book_scavenger` — tactile recreation of motifs from parent-uploaded books (or Evergreen picture-quest motifs when no books are uploaded)
- **26 Weekly Indian-Grounded Themes (`180+ days × Ages 4, 5, 6 = 540 packs`):** Mandi fruits & vegetables, monsoon & puddles, trains/autos/rickshaws, kitchen & spices, rangoli & shapes, wildlife & farms, festivals & lights, night sky & space, market counting, helping hands, gardens, and daily routines.
- **Optional Reference Book Grounding:** Parents may upload PDFs or photos of home books. Uploads have EXIF/metadata stripped and are converted into structured `ConceptCardV1` records (objects, phonics cues, counting motifs) **without redistributing copyrighted pages**.
- **Seamless Zero-Upload & Fallback Guarantee:** If a parent never uploads a book—or if an overnight generated pack is `QUARANTINED` or `REJECTED`—the child automatically receives the next `APPROVED` pack from the **180-day Evergreen Bank** with zero dead ends.

### 3.5 Rich 5-Modality Content Experience (Images, Animations, Short Videos, Interactive Voice & Music)
Mama delivers a complete, cohesive early-learning experience across **five tightly bounded, age-appropriate media modalities**—all grounded in everyday Indian life and curated into the 6-month Local + GCS catalog:

1. **2D Illustrations, Touch Sprites & Stickers:** Warm, high-contrast Indian-grounded characters, everyday objects, and sticker stamps (`gemini-nano-banana-3` / `2.1`, native transparency PNG and layered SVG).
2. **Interactive Animations:** Expressive Mama character rig (`idle`, `listening`, `speaking` lip-sync visemes, `encouraging`, `soft_wrap_wave`), animated letter/akshara/number stroke guides for `trace`, and reactive physics/keyframe motion for `cause_effect`, `sort_classify`, and `number_grab` (Lottie / layered SVG / Compose Canvas).
3. **Action-Triggered Short Educational Micro-Videos (`3s–15s`):** Bounded `gemini-omni-1.2-flash` clips (`3s–15s`) for visual storytelling and science moments—e.g., `cause_effect` seed-to-sprout or rain-to-rainbow transitions and `story_sequence` bringing a completed 3-panel story to life. **Anti-Addiction Guardrail:** Zero autoplay feeds, recommendations, or "next video" carousels; clips play only inside an active `PackScene` interaction and count toward the child's `1..30m` `TimerLedger`.
4. **Multilingual Interactive Voice & Expressive Dialogue:** Live `gemini-4-live` turn-taking (`en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, `minglish`) paired with offline `gemini-3.8-flash-tts` multi-speaker prompts and storytelling.
5. **Original Music, Rhymes & Calm Wind-Down Soundscapes:** Original, copyright-clean phonics, counting, and daily-habit songs (`lyria-4`), gentle 30-second rhythmic Indian acoustic/tabla/bansuri/marimba activity loops (`lyria-3-clip-preview` / `lyria-3.5`), tactile sound effects, and a soothing **Soft-Wrap Wind-Down Lullaby** at `cap - 2m` plus completion chime at `cap` so sessions end peacefully without screen-time tantrums.

### 3.6 Parent Control Plane, Google Authenticator (TOTP) Gate & DPDP Verifiable Consent
- **Strict Two-Plane Isolation:** Parents authenticate via **Google Cloud Identity Platform** (Credential Manager Google Sign-In or verified Email/Password) **plus Google Authenticator (RFC 6238 TOTP)**—never sharing Cloud IAM roles or endpoints with the Builder plane.
- **Dual-Purpose TOTP on Android:** Google Authenticator's 6-digit rotating code acts as **both** (a) **2FA on sign-in / new devices** and (b) the **unbreakable Play Families Parent Gate** required to enter the Parent Console (`15-minute` elevated session) or modify timers, profiles, book uploads, quarantine reviews, or deletions. Enrolls via 1-tap `otpauth://` deep-link + Copy Setup Key + QR code with **8 single-use hashed backup recovery codes**.
- **Offline Child Decoupling:** Child Play Mode operates 100% independently of Parent JWT expiry; local Evergreen playback runs offline without re-authentication.
- **Session Control & Offboarding:** Parent device session list & instant revocation, Builder account suspension (`ACTIVE | SUSPENDED`), and TOTP rotation via backup code + re-auth.
- **Verifiable Parental Consent (VPC):** Recorded as an immutable `ConsentReceiptV1` *before* enabling multi-child real-name profiles, book uploads, or live microphone turn-taking.
- **1-Tap Review Queue:** Parents review `QUARANTINED` custom scenes with 1-tap Approve / Reject.
- **Cascading Right-to-Erasure:** 1-tap delete for an individual child profile or the entire family wipes Identity Platform UID, Firestore profiles/ledgers/packs/concept cards/quotas, active voice tokens, and GCS uploads/personalized assets, backed by published grievance officer metadata required under India DPDP rules.

### 3.7 Parent Agent Safety Gate & Prime Security
- **100% Gate Coverage:** Every generated scene and multimodal asset (`image`, `svg_anim`, `lottie`, `video_clip`, `tts_audio`, `music_loop`, `sfx`)—both build-time Evergreen packs and overnight personalized packs—must pass the A2A `ParentAgent` (`APPROVED | QUARANTINED | REJECTED` + `reasons[]` + `confidence`).
- **Safety Checks:** Strict schema validity, age `4/5/6` tone & vocabulary appropriateness, visual/keyframe & lyric/audio safety (including child-hearing loudness limits), Indian cultural/language respect, deterministic anti-verbatim book checks, and zero PII/tracking.
- **Prime Security Mandate (Public Repo Safe):** `https://github.com/saurunkar/kiddo` is kept **public** intentionally with zero-tolerance secret hygiene—zero `AD_ID`/AAID, zero ad SDKs, zero embedded API keys/secrets/`google-services.json`/keystores in GitHub, Docker images, Cloud Build tarballs, or APKs. Automated secret scanning guards every commit, push, and build.

### 3.8 Per-User Quotas, Compliant Tracking & Universal Rate Limiting
- **First-Party Quotas (`FREE | STANDARD | PREMIUM` + Builder Overrides):** Every family account carries strict daily/monthly quotas for `gemini-4-live` voice seconds (max `1` concurrent session/child), book uploads & PDF pages, custom overnight/manual pack regenerations, TTS characters, and estimated AI cost—enforced transactionally before calling paid APIs.
- **Play-Families & DPDP Compliant Tracking (Zero Ad-Tracking):** First-party operational metering uses **opaque `family_id` and `child_id` only** (zero `AD_ID`, zero third-party child analytics SDKs, zero `display_name`/audio in logs or telemetry).
  - *Parent Insights:* Per-child daily minutes, `curriculum_day_index (1..180)`, module practice counts, language mix, and remaining family quotas.
  - *Builder FinOps & Health:* Active family counts, quota utilization, live stream concurrency, `429` hits, auth/TOTP anomaly spikes, and a **Global Daily AI Spend Circuit-Breaker** that gracefully degrades cloud generation to cached Evergreen + offline TTS if daily project spend crosses the Builder ceiling.
- **Universal Rate Limiting (All Users):** Enforced across anonymous IP, gateway/compute, authenticated `family_id`/`child_id`, and Builder admin endpoints, returning `HTTP 429` with `Retry-After` headers.

## 4. Non-Goals & Prohibitions
- No `AD_ID`/AAID, ad SDKs, behavioral tracking, third-party child analytics SDKs, social/chat features between families, or child login flows.
- No GCP Cloud IAM roles granted to any parent or end-user.
- No endless autoplay video feeds, "up next" carousels, or copyrighted third-party rhymes/music.
- No service account JSON keys in CI/CD, developer machines, or runtime containers.
- No pushing API keys, `.env` files, `google-services.json`, keystores, or credentials to GitHub or container layers.
- No raw copyrighted book page redistribution or unapproved third-party child SDKs.
- No dark patterns: no streaks, loot boxes, autoplay queues, leaderboards, or child-triggered cap extensions.

## 5. Acceptance Criteria & KPIs
- **6-Month Evergreen Readiness (All 5 Modalities):** `>= 540` unique `APPROVED` `DailyPackV1` packs (`180` days × Ages `4`, `5`, `6`), `>= 3,600` interactive scenes, shipping `image`, `svg_anim`, `lottie`, `video_clip` (`360p` local / `720p` GCS), `tts_audio`, and `music_loop` assets across the local `install-time` compact bundle and `asia-south1` GCS rolling Wi-Fi cache—runnable completely offline on Day 0 with zero parent uploads.
- **Two-Plane IAM & TOTP Security:** `0` GCP IAM roles assigned to end-users; Builder endpoints unreachable from customer API Gateway; `100%` pass on TOTP replay prevention, `5 attempts / 15 min` lockout, clock-skew (`±30s`), recovery-code rotation, and offline Child Play decoupling.
- **Quotas & Universal Rate Limiting:** `100%` enforcement of per-family quotas and 4-tier rate limits (`HTTP 429` + `Retry-After` verified across auth, voice-token, upload, timer, parent, and builder routes) plus Global Daily AI Spend Circuit-Breaker fallback test pass.
- **Multi-Child Isolation & Privacy:** Up to `5` profiles per family with independent names, ages, languages, `curriculum_day_index`, and `TimerLedger`; `0` occurrences of `display_name` in logs/traces/audit payloads/GCS paths.
- **Timer Integrity:** `0%` reset via force-close, clock skew, or device reboot across monotonic + `boot_id` + transactional Firestore ledger tests.
- **Multilingual Voice Fidelity:** Accurate language/code-mix matching on `gemini-4-live` across `en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `hinglish`, `tinglish`, `tanglish`, and `minglish`, with graceful offline TTS fallback.
- **Gate Coverage:** `100%` of scenes and packs carry scene-level and pack-level `ParentAuditEvent` verdicts.
- **Prime Security & Public-Repo Hygiene:** `0` secret leaks detected across public `saurunkar/kiddo` commits, pre-push hooks, CI `gitleaks`, Cloud Build Step-0 scan, and merged Android manifest audit (`AD_ID` absent).
- **Store & DPDP Readiness:** Pass Play Families Data Safety review, microphone permission scoping audit, VPC gating checks, and cascading deletion SLA verification.
