# Mama Educator (v1.4.0) — Technical Architecture & Engineering Specification

**Multilingual Voice & Tactile Early-Learning Companion for Indian Families (Ages 4–6)**  
**Production GCP Project:** `gdp-event-hrtrj7` | **Primary Region:** `asia-south1` (Mumbai, India)  
**Live HTTPS Edge (Global LB + Managed TLS + Cloud Armor):** `https://34.144.217.158.sslip.io/`  
**Live API Gateway Edge (Keyless OIDC Ingress):** `https://mama-gw-46r86g8t.an.gateway.dev/`  

---

## 1. Executive Technical Summary

**Mama Educator (`v1.4.0`)** is a production-deployed, security-hardened, offline-capable Progressive Web App (PWA) and native Android (`Jetpack Compose`) early-childhood learning platform engineered for children aged **4 to 6** across multilingual Indian households. Rather than relying on passive video feeds, dark-pattern streaks, or English-only text interfaces, Mama pairs a **zero-reading tactile activity stage** with **warm regional female voice companionship**, **bounded multimodal AI synthesis**, and **cryptographic parental controls**.

### Core Engineering Pillars

1. **Authentic 9-Language Indian Voice & Persona Architecture:** Native support for **5 Indian languages** (`mr-IN` Marathi, `hi-IN` Hindi, `ta-IN` Tamil, `te-IN` Telugu, `en-IN` Indian English) and **4 natural home code-mixes** (`minglish`, `hinglish`, `tanglish`, `tinglish`). Each language maps to a distinct regional female **Mama** SVG rig (Paithani, Banarasi, Kanjeevaram, Pochampally, Kalamkari, and Handloom saree palettes with `135 ms` viseme lip-sync), 9 distinct `gemini-4-live` female voices, and 9 expressive SSML Google Cloud TTS `FEMALE` voice profiles.
2. **Offline-First 540-Pack Evergreen Bank + Bounded Personalized AI:** Ships a deterministic, SHA-256 content-addressed **6-month curriculum bank** (`540` packs = `3` age bands × `180` days, `3,240` scenes, `29,160` language-pure localized prompts across `26` Indian weekly themes and `8` learning modules) streamed into IndexedDB for instant zero-key play, augmented online by **`gemini-helium` Book Studio vision** and **`google-adk` + `a2a-sdk` safety-gated daily pack synthesis**.
3. **Zero-Trust Cloud Run Gen2 & Keyless WIF/OIDC Topology (`asia-south1`):** One multi-stage, non-root (`uid 10001`), immutable `sha256`-pinned container image powers three isolated Cloud Run Gen2 services (`mama-api`, `mama-curriculum-worker`, `mama-parent-agent`) behind Global External HTTPS Load Balancing, Cloud Armor WAF, and GCP API Gateway using keyless Service Account OIDC tokens—zero service account JSON keys in source, CI, or runtime.
4. **Two-Plane IAM, `__Host-` Cookies & Mandatory RFC 6238 TOTP 2FA:** Strictly separates **Plane A (Builder OIDC)** from **Plane B (Parent Google OIDC + HMAC-SHA256 `__Host-mama_session` & 15-minute `__Host-mama_elevated` `HttpOnly` cookies + double-guard CSRF)**. Paid AI routes (`/v1/voice/live-token`, `/v1/books/upload-url`, `/v1/books/ingest`) require active Google Authenticator TOTP enrollment, while offline Parent Mode exit is protected by WebAuthn platform passkeys and `210,000`-iteration `PBKDF2-SHA256` PINs.
5. **India DPDP Act 2023 & Google Play Families Compliance by Construction:** Enforces Verifiable Parental Consent (`ConsentReceiptV1`) prior to child profile creation, `AES-256-GCM` envelope encryption for child `display_name` and TOTP secrets bound to tenant AAD, volatile RAM-only `{{CHILD_NAME}}` hydration, zero `AD_ID`/AAID or third-party trackers, `24h` raw upload quarantine auto-deletion, server-authoritative `20s` anti-refresh timer leases (`1–30 min/day`), and 1-tap cascading account/child erasure.

### System At-a-Glance Metrics

| Engineering Dimension | Production Value / Guarantee |
| :--- | :--- |
| **GCP Project & Compute Region** | `gdp-event-hrtrj7` — `asia-south1` (Mumbai, India), Cloud Run Gen2 (`--no-allow-unauthenticated`) |
| **Public HTTPS Endpoints** | `https://34.144.217.158.sslip.io/` (Global HTTPS LB + TLS) & `https://mama-gw-46r86g8t.an.gateway.dev/` |
| **Microservice Topology** | Single immutable `sha256` image -> `mama-api`, `mama-curriculum-worker` (internal), `mama-parent-agent` (internal) |
| **Supported Languages** | `9` (`mr-IN`, `minglish`, `hi-IN`, `hinglish`, `ta-IN`, `tanglish`, `te-IN`, `tinglish`, `en-IN`) |
| **Evergreen Curriculum Scale** | `540` packs × `6` scenes = `3,240` scenes × `9` languages = `29,160` verified prompts (`26` themes, `8` modules) |
| **Interactive Activity Engines** | `5` (`tap`, `drag_drop`, `sort`, `trace` multi-stroke Indic/Latin canvas, `voice_turn`) |
| **Live & Generative AI Stack** | `gemini-4-live` (ZDR WebSocket), `gemini-helium` (`store=False`), Cloud TTS v1 SSML + `gemini-3.8-flash-lite-tts` |
| **Media Studio Cloud Adapters** | `gemini-nano-banana-3` (layered SVG), `gemini-omni-1.2-flash` (`3–15s` video), `lyria-4` (instrumental audio) |
| **Automated Verification Suite** | `136` Python `pytest` tests + `11` PWA `Vitest` suites + `29,160` language-purity assertions + `0` secret findings |

---

## 2. Product & Curriculum Mindmap Breakdown

![Product, AI & Curriculum Mindmap](../diagrams/01_product_curriculum_mindmap.png)

### 2.1 Nine Indian Languages & Regional Female Mama Personas

Every child interacts with **Mama**—a warm, affectionate maternal companion rendered as an animated layered SVG character (`web/src/child/MamaMascot.tsx` and `web/src/child/curriculumMeta.ts`) with `135 ms` real-time viseme mouth articulation (`rest`, `ah`, `oh`, `ee`, `mm`), gentle breathing/encouragement motion, tactile poke-to-giggle haptics (`navigator.vibrate(15)`), and culturally grounded regional attire:

| `LanguageTag` | Script / Register | Persona Style (`regionKey`) | Saree, Bindi, Hair Flower & Jewelry | `gemini-4-live` Female Voice | Cloud TTS v1 Female Profile (`speakingRate` / `pitch`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`mr-IN`** | Marathi (Devanagari — `मामा`) | `mr_paithani` | Purple/Green Paithani, `chandrakor` bindi, `mogra` gajra, `nath` | `Aoede` | `mr-IN-Wavenet-A` (`FEMALE`, `0.86x`, `+1.0st`) |
| **`minglish`** | Marathi-English (`Mama`) | `minglish_festive` | Pink/Gold Festive saree, `chandrakor` bindi, `rose`, `studs` | `Leda` | `mr-IN-Wavenet-C` (`FEMALE`, `0.87x`, `+2.2st`) |
| **`hi-IN`** | Hindi (Devanagari — `मामा`) | `hi_banarasi` | Saffron/Crimson Banarasi, `round` bindi, `marigold`, `jhumka` | `Kore` | `hi-IN-Neural2-A` (`FEMALE`, `0.86x`, `+0.8st`) |
| **`hinglish`** | Hindi-English (`Mama`) | `hinglish_pastel` | Teal/Coral Pastel drape, `tiny` bindi, `lotus`, `jhumka` | `Zephyr` | `hi-IN-Neural2-D` (`FEMALE`, `0.87x`, `+1.8st`) |
| **`ta-IN`** | Tamil (`மாமா`) | `ta_kanchipuram` | Emerald/Magenta Kanjeevaram, `kungumam`, `jasmine`, `jhumka` | `Callirrhoe` | `ta-IN-Wavenet-A` (`FEMALE`, `0.86x`, `+1.0st`) |
| **`tanglish`** | Tamil-English (`Mama`) | `tanglish_breezy` | Ocean-Blue/Amber silk, `kungumam`, `jasmine`, `studs` | `Despina` | `ta-IN-Wavenet-C` (`FEMALE`, `0.87x`, `+2.0st`) |
| **`te-IN`** | Telugu (`మామా`) | `te_pochampally` | Ruby/Indigo Pochampally Ikat, `bottu`, `kanakambaram`, `jhumka` | `Vindemiatrix` | `te-IN-Standard-A` (`FEMALE`, `0.86x`, `+0.6st`) |
| **`tinglish`** | Telugu-English (`Mama`) | `tinglish_kalamkari` | Violet/Cyan Kalamkari, `bottu`, `kanakambaram`, `studs` | `Autonoe` | `te-IN-Standard-A` (`FEMALE`, `0.90x`, `+2.2st`) |
| **`en-IN`** | Indian English (`Mama`) | `en_handloom` | Indigo/Teal Handloom cotton, `tiny` bindi, `lotus`, `studs` | `Sulafat` | `en-IN-Neural2-A` (`FEMALE`, `0.86x`, `+1.0st`) |

### 2.2 Five Tactile & Voice Activity Engines

Each `PackScene` binds one of 8 curriculum modules to a strictly typed, discriminated-union `InteractionSpec` (`kind` in `src/contracts/models.py`) rendered identically across React (`web/src/child/engines/*.tsx`) and Android Compose (`ActivityEngines.kt`):

1. **`TapEngine` (`TapSpec`):** Large `>= 64dp` high-contrast object cards (`target_ids` + `correct_target_ids` + playful distractors such as `cloud`/`leaf` in `NUMBER_GRAB`). Supports progressive counting taps and spotlight glow hints on gentle mistakes.
2. **`DragDropEngine` (`DragDropSpec`):** Pointer-capture touch dragging (`draggable_ids` -> `drop_zone_map`) with magnetic snap zones, spring physics return on miss, and zero scroll-jacking.
3. **`SortEngine` (`SortSpec`):** Two-bucket categorical classification (`buckets` + `item_bucket_map`, e.g., `dry`/`wet`, `floats`/`sinks`, `round`/`corners`, `farm`/`jungle`) with tactile card elevation and spoken bucket reinforcement.
4. **`TraceCanvasEngine` (`TraceSpec`):** Multi-stroke guided SVG path tracing (`glyph`, `stroke_path_svg`, `tolerance_px: 8..80`) supporting Devanagari (`आ`, `क`, `ग`, `च`), Tamil (`மா`, `க`, `தா`, `வ`), Telugu (`మా`, `గ`, `తా`, `బ`), and Latin glyphs with an animated glowing guide dot and waypoint proximity scoring.
5. **`VoiceTurnEngine` (`VoiceTurnSpec`):** Real-time `gemini-4-live` bidirectional audio streaming (`16 kHz` PCM mic capture + `24 kHz` PCM playback, `max_turns: 1..8`) paired with `offline_touch_choices` so every voice scene remains 100% playable offline or without microphone permission.

### 2.3 Age-Banded Pedagogy: Age 4 Zero-Reading UX vs. Age 5–6 Sight-Word Scaffolding

| Pedagogical Control | Age 4 (`age_years = 4`) | Age 5 (`age_years = 5`) | Age 6 (`age_years = 6`) |
| :--- | :--- | :--- | :--- |
| **Hard Scene Duration Ceiling (`AGE_MAX_SCENE_SEC`)** | **`90 s`** max per scene | **`120 s`** max per scene | **`180 s`** max per scene |
| **Visual Text Density** | **Zero-Reading Mode:** oversized `26–28 rem` avatar/tiles; prompt text hidden behind optional speech-bubble toggle | **Emergent Sight-Word Mode:** large picture cards paired with bold single-word script labels | **Early Reader Mode:** short 4–8 word bilingual/native phrase ribbons with syllable cues |
| **Onboarding & Mistake Scaffolding** | Automatic animated **`HandHintOverlay`** finger coach on scene entry + spotlight target pulse after 1st gentle miss | Animated hand coach on idle/retry + spoken `gentle_retry_cue` | Encouraging spoken clue + target highlight after 2nd miss |
| **Conversational Pacing Across Scenes** | Scene 1 (`scene_idx == 0`) greets `{{CHILD_NAME}}` warmly; Scenes 2–6 (`scene_idx >= 1`) jump straight into playful singular child invitations (zero repetitive `"Namaste"`/`"Hello"` across scenes, zero stiff plural/formal imperatives) | Same natural conversational continuity with richer counting (`1–8`) and sorting pairs | Multi-step cause-effect, 3-beat story sequencing, and real-world book scavenger prompts |

### 2.4 The 540-Pack Evergreen Curriculum Bank (26 Themes × 8 Modules)

`catalog/evergreen_v1/packs_540.jsonl.gz` (mirrored byte-for-byte in `android/app/src/main/assets/evergreen_v1/` and `gs://mama-assets-gdp-event-hrtrj7/evergreen/`) provides **6 months of daily structured play** (`180` days × `3` ages = `540` packs; `6` scenes/pack = `3,240` scenes; `9` languages/scene = `29,160` localized prompts), verified by `manifest.json` (`EvergreenCatalogManifestV1`) with per-pack SHA-256 digests:

- **8 Pedagogical Modules (`ModuleId`):**
  1. `phonics_echo` (`VOICE_TURN` — letter/akshara sound echoing & slow syllable breakdown)
  2. `number_grab` (`TAP` — one-to-one object counting with playful visual distractors)
  3. `sort_classify` (`SORT` — dual-bucket property, habitat, and shape classification)
  4. `cause_effect` (`DRAG_DROP` — everyday physical intuition, e.g., paper boat on puddle, turmeric in warm milk)
  5. `story_sequence` (`DRAG_DROP` — 3-beat narrative ordering without time pressure)
  6. `pattern_mat` (`TRACE` — guided multi-stroke Indic/Latin glyph & rangoli geometry tracing)
  7. `habits_emotion` (`TAP` — gentle socio-emotional habits, gratitude, breathing, and sharing)
  8. `book_scavenger` (`TAP` — off-screen physical world & picture-book observation bridge)
- **26 Culturally Grounded Indian Weekly Themes (`src/evergreen/themes.py`):**
  `mandi_fruits`, `monsoon_puddles`, `trains_autos`, `kitchen_spices`, `rangoli_shapes`, `jungle_farm_animals`, `festivals_of_light`, `night_sky_moon`, `rivers_boats`, `musical_instruments`, `community_helpers`, `garden_seeds`, `healthy_habits`, `colors_of_india`, `counting_coins_beads`, `weather_seasons`, `birds_trees`, `toy_workshop`, `family_sharing`, `shapes_around_home`, `water_float_sink`, `shadows_light`, `market_basket`, `morning_bedtime_routines`, `storytelling_puppets`, and `earth_nature_care`.

---

## 3. System & Cloud Infrastructure Architecture

![GCP asia-south1 & Gemini 4 System Architecture](../diagrams/02_system_cloud_architecture.png)

### 3.1 Edge, Ingress & Service Worker Caching Architecture

1. **Client PWA & Service Worker (`web/public/sw.js`):**
   - Precaches and serves **only** immutable public shell assets (`mama-shell-v1.1.0`: `/`, `/manifest.webmanifest`, `/assets/*`, `/icons/*`) and the public Evergreen catalog (`mama-evergreen-v1.1.0`: `/catalog/evergreen_v1/manifest.json`, `/catalog/evergreen_v1/packs_540.jsonl.gz`).
   - Enforces a **strict network-only bypass** (`isNeverCacheApiPath`) for all `/v1/*`, `/internal/*`, `/a2a/*`, and `/healthz` requests so authenticated responses, CSRF tokens, or hydrated child prompts never touch browser Cache Storage.
   - Streams raw `packs_540.jsonl.gz` (`media_type="application/gzip"`, no automatic `Content-Encoding` stripping) directly through the browser's native `DecompressionStream('gzip')` into IndexedDB (`web/src/lib/offlineCatalog.ts`).
2. **Dual Hardened HTTPS Ingress Paths:**
   - **Primary Browser & PWA Origin (`https://34.144.217.158.sslip.io/`):** Global External Application Load Balancer (`mama-lb-ip`) terminating Google-Managed TLS (`:443`), protected by **Cloud Armor WAF** (`infra/cloud-armor-policy.yaml` / `mama-waf-policy`), routing via Serverless NEG to `mama-api` in `asia-south1`.
   - **Managed API Gateway (`https://mama-gw-46r86g8t.an.gateway.dev/`):** GCP API Gateway (`mama-public-api` / `mama-gw`) authenticating to private Cloud Run via dedicated keyless Service Account **`mama-gateway-invoker@gdp-event-hrtrj7.iam.gserviceaccount.com`** (`roles/run.invoker`).
   - **ESPv2 Header-Forwarding Awareness (`src/auth/dependencies.py`):** Because API Gateway's ESPv2 sidecar injects its own SA OIDC bearer token into `Authorization` and moves client bearer headers to `X-Forwarded-Authorization`, `get_parent_principal` evaluates `X-Forwarded-Authorization` -> `__Host-mama_session` cookie -> `Authorization` in strict order so ESPv2's invoker token never shadows parent session cookies or bypasses CSRF checks.

### 3.2 Three-Service Cloud Run Gen2 Topology (Single Immutable `sha256` Image)

`Dockerfile` builds the React/TypeScript PWA (`npm ci && npm run build` in stage 1) and packages the FastAPI/ADK Python 3.12 runtime (`uv sync --frozen --no-dev` in stage 2) running as unprivileged user `mama` (`uid 10001`), verified by keyless Cloud Build (`cloudbuild.yaml`) and deployed by exact `sha256:...` digest across three `asia-south1` Cloud Run Gen2 services differentiated by `SERVICE_ROLE`:

| Cloud Run Gen2 Service | `SERVICE_ROLE` | Ingress & Auth Policy | Dedicated Runtime Service Account | Primary Responsibilities |
| :--- | :--- | :--- | :--- | :--- |
| **`mama-api`** | `api` | `--no-allow-unauthenticated` (invoked only via LB Serverless NEG & `mama-gateway-invoker`) | `mama-api-sa@gdp-event-hrtrj7.iam.gserviceaccount.com` | Serves static PWA + Evergreen catalog, `/v1/public/*`, Plane B Parent Auth/TOTP/Consent/Profiles/Timer, `/v1/voice/live-token`, `/v1/books/*`, `/v1/parent/quarantine`, and Plane A `/internal/builder/*`. |
| **`mama-curriculum-worker`** | `worker` | `--ingress=internal` `--no-allow-unauthenticated` (Cloud Tasks & `mama-api-sa` OIDC only) | `mama-worker-sa@gdp-event-hrtrj7.iam.gserviceaccount.com` | Executes `/internal/worker/plan-pack`: runs the `google-adk` `MasteryAnalystAgent` + `LoopAgent` (`PackPlannerAgent` + `ParentGateBridgeAgent`) and persists approved `DailyPackV1` docs. |
| **`mama-parent-agent`** | `parent-agent` | `--ingress=internal` `--no-allow-unauthenticated` (`mama-worker-sa` & `mama-api-sa` OIDC only) | `mama-parent-agent-sa@gdp-event-hrtrj7.iam.gserviceaccount.com` | Hosts standard **A2A v1.4** (`/.well-known/agent-card.json`, `POST /a2a` JSON-RPC 2.0) + `/a2a/parent-gate/evaluate`, running deterministic hard-reject gates + `gemini-decision-2` rubric scoring. |

### 3.3 Durable State CAS, Asset Quarantine Lifecycle & Secret Manager

- **`GcsAtomicStorageBackend` (`src/storage/gcs_backend.py` -> `gs://mama-state-gdp-event-hrtrj7`):**
  - Persists canonical UTF-8 JSON documents under `collections/{collection}/{doc_id}.json` across 11 strictly allowlisted collections (`families`, `consents`, `children`, `totp_enrollments`, `parent_sessions`, `timer_ledgers`, `usage_quotas`, `telemetry_events`, `global_state`, `daily_packs`, `book_jobs`).
  - Implements **optimistic-concurrency Compare-And-Swap (CAS)** inside `update_in_transaction`: uses `if_generation_match=0` for atomic creation and `if_generation_match=existing.generation` on read-modify-write/delete, with up to **`8` bounded exponential-jitter retries** on HTTP `412 PreconditionFailed`.
  - Supports atomic tenant erasure via `delete_child_cascade(family_id, child_id)` and `delete_family_cascade(family_id)`.
  - Provisioned alongside native **Cloud Firestore `(default)`** in `asia-south1` for multi-backend compatibility (`STORAGE_BACKEND=gcs|firestore|memory`).
- **Assets & Quarantine Bucket (`gs://mama-assets-gdp-event-hrtrj7`):**
  - Enforces **Uniform Bucket-Level Access (UBLA)** and **Public Access Prevention (`enforced`)**.
  - Applies `infra/gcs-quarantine-lifecycle.json` to automatically purge raw parent book uploads under `uploads-quarantine/{family_id}/{job_id}` after **`24 hours`** (`Age: 1 day` -> `Delete`).
- **Regional Secret Manager (`asia-south1`):**
  - Injects `gemini-api-key` (`GEMINI_API_KEY`), `mama-pii-key` (`MAMA_PII_KEY_B64`), and `mama-cookie-secret` (`MAMA_COOKIE_SECRET`) via resource-level `roles/secretmanager.secretAccessor` bindings—never stored in `.env` files, build args, or client bundles.
- **Strict Response Hardening (`src/main.py`):**
  - Every HTTP response emits `Content-Security-Policy` (`default-src 'self'`, `connect-src 'self' wss://generativelanguage.googleapis.com https://accounts.google.com`, `frame-ancestors 'none'`, `object-src 'none'`), `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `Permissions-Policy: camera=(), geolocation=(), payment=(), usb=(), microphone=(self)`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
  - All `/v1/*` (except public cacheable `/v1/public/tts`), `/internal/*`, and `/a2a/*` routes enforce `Cache-Control: no-store`.
  - Static file resolution (`_resolve_safe_static_file` + raw ASGI `raw_path` middleware) blocks `%2e%2e`, `%5c`, `..`, null bytes, drive colons, and symlinks with immediate `403 Forbidden`.

---

## 4. Gemini 4 & Neural Speech Stack

![Multi-Agent ADK Pack Planner, A2A Safety Gate & Voice Pipeline](../diagrams/05_ai_safety_a2a_pipeline.png)

### 4.1 `gemini-4-live` Constrained Bidirectional Voice (`src/live_voice/live4_service.py`)

When a parent has granted `allow_live_voice=True` in `ConsentReceiptV1`, enrolled active TOTP 2FA, and the child's daily timer and quota ledgers allow active play, `POST /v1/voice/live-token` mints a constrained, short-lived WebSocket credential for **`gemini-4-live`**:

- **Constrained WebSocket Endpoint:** `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained` (`http_options={"api_version": "v1beta"}`).
- **Zero Data Retention (ZDR) by Omission:** `build_live4_setup` explicitly omits `SessionResumptionConfig` / `session_resumption` so Google servers retain zero conversational audio or session state across turns.
- **Single-Use Ephemeral Token Constraints:** Calls `client.auth_tokens.create` with:
  - `uses = 1` (single WebSocket connection handshake; replay impossible)
  - `new_session_expire_time = now + 60s` (`HANDSHAKE_EXPIRE_SEC = 60`)
  - `expire_time = now + min(timer_remaining_sec, 300)` (`MAX_EPHEMERAL_TTL_SEC = 300`, dynamically clamped to the child's remaining daily screen-time budget)
  - Locks `BidiGenerateContentSetup` to `model="gemini-4-live"`, `response_modalities=["AUDIO"]`, and the child's regional female `prebuilt_voice_config` (`Aoede`, `Leda`, `Kore`, `Zephyr`, `Callirrhoe`, `Despina`, `Vindemiatrix`, `Autonoe`, or `Sulafat`).
- **Strict `thinking_level` & `NON_BLOCKING` Stage Tools:** Validates UPPERCASE `thinking_level` (`MINIMAL` default for lowest voice latency; `LOW`, `MEDIUM`, `HIGH` supported) and enforces `behavior: "NON_BLOCKING"` across all 4 child-safe UI stage tools (`LiveUiToolCallV1`):
  1. `highlight_hint_target(target_id)` — pulses a visual card on screen while Mama speaks
  2. `trigger_mama_expression(expression)` — transitions Mama between `idle`, `listening`, `speaking`, `encouraging`, and `soft_wrap_wave`
  3. `replay_slow_phonics(phonics_cue)` — displays and chimes a slow phoneme/akshara breakdown
  4. `complete_voice_scene(encouragement_badge)` — gently advances the scene after a warm spoken turn

### 4.2 `gemini-helium` Book Vision & `google-adk` + `a2a-sdk` Curriculum Synthesis

1. **Multimodal Book Concept Extraction (`src/book_ingest/extractor.py`):**
   - Invokes **`gemini-helium`** (`v1beta`, `store=False`) on EXIF-stripped PNG bytes (`types.Part.from_bytes`) and/or truncated PDF text (`<= 8,000` prompt chars from `<= 40,000` extracted chars) using structured JSON output (`_ExtractedConceptsPayload`: 1-word concrete `objects`, `/x/ as in word` `phonics_cues`, and `<n> <noun>` `counting_motifs`), explicitly forbidding verbatim sentence copying. Falls back seamlessly to deterministic noun/phonics/motif mining when `ENABLE_LIVE_AI=false`.
2. **Real `google-adk` Multi-Agent Graph (`src/agents/curriculum_graph.py`):**
   - **`MasteryAnalystAgent` (`LlmAgent`):** Inspects PII-free `TelemetryEventV1` mastery signals (`read_child_telemetry`) and active family `ConceptCardV1` records (`fetch_family_concept_cards`) to write a validated `MasteryBriefV1` into `session.state["pedagogy_brief"]`.
   - **`pack_synthesis_loop` (`LoopAgent`, `max_iterations = max_retries + 1`, default `3`):**
     - **`PackPlannerAgent` (`LlmAgent`, `model="gemini-helium"`, `store=False`):** Synthesizes a candidate `DailyPackV1` constrained to `child.enabled_modules`, age ceiling `AGE_MAX_SCENE_SEC`, and `ConceptCardV1` motifs (with `child.display_name` redacted to `"Child"` before LLM invocation).
     - **`ParentGateBridgeAgent` (`BaseAgent` -> `a2a-sdk` v1.4):** Submits `A2AParentGateTaskV1` over JSON-RPC 2.0 (`POST /a2a` with internal Cloud Run OIDC bearer auth) to **`mama-parent-agent`**.
     - **Bounded Escalation & Guaranteed Fallback:** On `APPROVED` or `QUARANTINED`, sets `EventActions(escalate=True)` to exit the loop cleanly. On `REJECTED`, injects `gate_feedback` reasons into `session.state` for self-correction up to `max_retries=2`. If unapproved after bounded retries (or `QUARANTINED` pending parent review), `plan_daily_pack` immediately serves the child's verified **Evergreen 540-pack** (`used_fallback=True`) so child playtime is **never blocked**.

### 4.3 Four-Tier Regional Female Neural Speech Chain (`POST /v1/public/tts`)

`src/live_voice/tts_service.py` guarantees sub-second, expressive regional female speech for every scene prompt and coaching hint across all 9 languages without exposing API keys or logging hydrated child names:

1. **Tier 1 — Thread-Safe SHA-256 LRU Cache (`512` entries):** Keyed by `SHA-256(language_tag + ":" + text)` in process RAM (`X-Mama-TTS-Cache: HIT|MISS`, `Cache-Control: public, max-age=86400`).
2. **Tier 2 — Google Cloud Text-to-Speech v1 REST (`text:synthesize` via keyless ADC):** Uses the 9 regional `FEMALE` Wavenet/Neural2/Standard voices with `build_expressive_mama_ssml`:
   ```xml
   <speak><prosody rate="92%" pitch="+1.5st">अरे वा अनन्या!<break time="220ms"/> चला मोजूया!<break time="220ms"/></prosody></speak>
   ```
   Automatically retries with plain `{"text": ...}` if an upstream voice rejects SSML tags.
3. **Tier 3 — `gemini-3.8-flash-lite-tts` (`v1beta`, `store=False`):** Secondary live neural fallback mapped to the 9 distinct female Gemini voices (`Aoede`..`Sulafat`).
4. **Tier 4 — Deterministic Loud-Safe WAV Chime (`<= -18 dBFS`, `24 kHz` PCM):** Zero-dependency harmonic chime tuned per language (`440.0 Hz` to `698.46 Hz`) ensuring 100% deterministic offline/test resilience.

### 4.4 Evergreen Media Studio Architecture (`src/evergreen/media_studio.py`)

- **Zero-Key Deterministic Local Bundle:** Synthesizes 10 four-layer `256×256` SVGs (`layer-bg`, `layer-base`, `layer-detail`, `layer-highlight`), 30 fps Lottie `v5.12.1` vector animation rigs, and `<= -16.0 LUFS` normalized `16 kHz` 16-bit mono WAV audio (`soft_wrap_lullaby.wav`, `completion_stamp_chime.wav`, `rhythm_pulse_bed.wav`), content-addressed by SHA-256.
- **Opt-In `v1beta` (`store=False`) Cloud Studio Adapters:**
  - `gemini-nano-banana-3` — layered child-safe vector SVG sprite generation
  - `gemini-omni-1.2-flash` — bounded `3–15s` action-triggered micro-videos (`autoplay: Literal[False]`)
  - `gemini-3.8-flash-tts` — batch multilingual narration authoring
  - `lyria-4` & `lyria-3-clip-preview` — instrumental-only calm background music (`lyria-realtime-exp` is explicitly blocked in code)

---

## 5. End-to-End Data Flows & Privacy Lifecycle

![End-to-End Data Flow & Privacy/TTL Boundary Diagram](../diagrams/03_data_flow_privacy_dfd.png)

### 5.1 Child Profile Envelope Encryption, Volatile Hydration & Log Redaction

1. **At-Rest `AES-256-GCM` Envelope Encryption (`src/storage/crypto.py`):**
   - `ChildProfileV1.display_name` and `TotpEnrollmentV1.kms_wrapped_secret` are encrypted prior to storage using a 32-byte Secret Manager key (`MAMA_PII_KEY_B64`), a fresh CSPRNG 12-byte nonce per write, and tenant-bound Additional Authenticated Data (`AAD = "child:{family_id}:{child_id}"` or `"totp:{family_id}"`), serialized as `v1:<base64url(nonce || ciphertext || gcm_tag)>`. Cross-tenant document swapping fails GCM tag verification immediately.
2. **Volatile RAM-Only Name Hydration:**
   - Stored `DailyPackV1` templates contain only the placeholder token `{{CHILD_NAME}}` (in Scene 1).
   - `hydrate_pack_for_child` and `build_live4_setup` substitute `child.display_name` **strictly in volatile memory** during authenticated response serialization.
   - Before invoking `plan_daily_pack` / `gemini-helium`, `src/main.py` strips `display_name` via `child.model_copy(update={"display_name": "Child"})` so child PII is never sent to pack-planning LLMs.
   - On the PWA client, child profiles live in React state RAM only—never persisted to `localStorage`, `sessionStorage`, `IndexedDB`, or Service Worker caches.
3. **Structured JSON PII Scrubbing & OpenTelemetry (`src/observability.py`):**
   - `PiiRedactingJsonFormatter` recursively redacts 18 sensitive field names (`display_name`, `child_name`, `totp_secret`, `otpauth_uri`, `backup_codes`, `authorization`, `api_key`, `id_token`, `email`, etc.) and regex-scrubs API keys (`AIza...`), OAuth tokens (`ya29...`), ephemeral `auth_tokens/...`, bearer headers, and email addresses into `[REDACTED]` before writing Cloud Logging JSON with W3C `traceparent` (`logging.googleapis.com/trace`) correlation.

### 5.2 Book Studio Upload Sanitization, TTL Lifecycle & Copyright Guard

1. **Strict Binary & Decompression-Bomb Sanitization (`src/book_ingest/sanitizer.py`):**
   - Enforces `<= 15 MiB` (`15,728,640 B`) payload cap and exact magic-byte signature matching against declared MIME (`\xff\xd8\xff` JPEG, `\x89PNG\r\n\x1a\n` PNG, `RIFF....WEBP`, `%PDF-`).
   - **Image Guard:** Rejects images `> 40,000,000` pixels (`MAX_IMAGE_PIXELS`), verifies image integrity, and executes `strip_image_exif`—constructing a clean RGB/RGBA pixel buffer that strips **100% of EXIF, GPS coordinates, camera serials, XMP, IPTC, and ICC metadata** in RAM before any vision call.
   - **PDF Guard:** Rejects encrypted PDFs, enforces `1..30` pages (`MAX_PDF_PAGES`), inspects raw content streams to block decompression bombs (`> 32 MiB` decompressed or `> 100x` expansion ratio), and truncates extracted text to `40,000` chars.
2. **Dual TTL & Instant Erasure:**
   - Raw quarantine blobs (`uploads-quarantine/{family_id}/{job_id}`) carry `raw_expires_at = created_at + 24h` enforced by GCS bucket lifecycle rules.
   - Derived `ConceptCardV1` records carry `expires_at = now + 30d` (configurable `1..90d`), filter out expired cards automatically on read, and support instant 1-tap `DELETE /v1/books/concept-cards/{card_id}`.
3. **SHA-256 5-Gram Copyright & A2A Child-Safety Gate (`src/parent_agent/evaluator.py`):**
   - During ingestion, `normalize_and_hash_ngrams(text, n=5)` stores only one-way SHA-256 hex digests of normalized 5-word windows (`source_ngram_hashes`)—never raw book prose.
   - `mama-parent-agent` evaluates every candidate `DailyPackV1` against **8 deterministic hard-reject invariants** before rubric scoring:
     1. Zero `http://` or `https://` URLs
     2. Zero email addresses or `>= 10`-digit phone numbers
     3. Zero advertising identifier references (`ad_id`, `gaid`, `aaid`, `idfa`)
     4. Zero manipulative dark patterns (`streak`, `loot_box`, `one more round`, `buy now`, `subscribe`)
     5. Scene `max_sec <= AGE_MAX_SCENE_SEC[age_years]` (`90s` / `120s` / `180s`)
     6. Audio `loudness_lufs <= -14.0 LUFS`
     7. Video `autoplay == False` and `3 <= duration_sec <= 15`
     8. **Copyright 5-gram overlap `< 5%`** against `source_ngram_hashes`
   - Scenes passing all hard gates are scored (`[0.0, 1.0]`) via `gemini-decision-2` / deterministic warmth rubric: **`>= 0.85` -> `APPROVED`**, **`[0.60, 0.85)` -> `QUARANTINED`** (routed to Parent Console Safety Queue), **`< 0.60` or hard violation -> `REJECTED`**.

### 5.3 Server-Authoritative Monotonic Timer & 20-Second Anti-Refresh Lease

`src/timer/service.py` prevents children from extending screen time by refreshing the browser (`F5`), rolling back the system clock, or rebooting the device:

- **IST Daily Ledger (`{family_id}:{child_id}:{YYYY-MM-DD}`):** Tracks `cap_minutes` (`1..30`), `consumed_sec`, `boot_id`, `last_monotonic_ms`, `paused`, and `lock_state`:
  - `ACTIVE`: `consumed_sec < cap_sec - 120`
  - `SOFT_WRAP`: `cap_sec - 120 <= consumed_sec < cap_sec` (final 2-minute gentle wind-down window)
  - `LOCKED`: `consumed_sec >= cap_sec`
- **Same-Boot Rollback Clamping:** If `boot_id == ledger.boot_id` and `monotonic_ms < last_monotonic_ms`, the backward jump is ignored (`consumed_sec` never decreases).
- **20-Second Server-Authoritative Lease (`timer_lease:{family_id}:{child_id}:{date_ist}`):** Every active heartbeat issues a `20s` wall-clock server lease (`X-Timer-Lease-Sec: 20`, `X-Timer-Lease-Until-UTC`). If a child presses `F5` (generating a new `boot_id` with `monotonic_ms = 0`) while an unpaused lease is active, `apply_heartbeat` reconciles `min(20, now_utc - lease_started_utc)` wall-clock seconds into `consumed_sec` inside the CAS transaction—eliminating refresh-loop bypasses.
- **Closed-Loop Next-Day Pack Dispatch:** The exact transition from `ACTIVE`/`SOFT_WRAP` -> `LOCKED` triggers `dispatch_next_day_pack_job` (Cloud Tasks OIDC -> `mama-curriculum-worker`) so tomorrow's personalized pack is pre-synthesized overnight.

---

## 6. Dual-Mode User Flows (Parent Lifecycle & Child Play Loop)

![Dual-Swimlane User Flow — Parent Lifecycle & Zero-Reading Child Play Loop](../diagrams/04_user_flow_parent_and_child.png)

### 6.1 Swimlane A — Parent Onboarding, 2FA Elevation & 5-Tab Console

1. **Pre-Login Transparent DPDP Notice (`LegalPoliciesModal.tsx`):** Before authentication, parents can inspect plain-language Privacy, DPDP Child Data, Retention/TTL, and Grievance Officer disclosures—with zero background network tracking or third-party scripts prior to consent.
2. **Google Sign-In & Cookie Session Binding (`POST /v1/parent/auth/google`):** Verifies the Google OIDC `id_token` (`aud == cfg.web_client_id`, `iss` in Google accounts, `email_verified == True`), creates `ParentAuthSessionV1`, sets `__Host-mama_session` (`HttpOnly; Secure; SameSite=Strict; Path=/`), and returns `{authenticated, family_id, csrf_token, totp_enrolled, totp_elevated}`—never exposing raw session tokens to JavaScript.
3. **DPDP Verifiable Parental Consent (`POST /v1/parent/consent`):** Records an immutable `ConsentReceiptV1` capturing `allow_real_name`, `allow_book_uploads`, and `allow_live_voice` toggles.
4. **Mandatory RFC 6238 Google Authenticator 2FA (`TotpSetupCard.tsx`):**
   - `POST /v1/parent/totp/enroll` generates a 160-bit Base32 secret (`AES-256-GCM` wrapped) and 8 single-use `PBKDF2-SHA256` backup codes **once**. Once `TotpStatus.ACTIVE`, re-enrollment is locked (`409 TOTP_ALREADY_ACTIVE`) unless rotated via a valid backup code (`POST /v1/parent/totp/recover`).
   - `POST /v1/parent/totp/verify` enforces `last_verified_totp_step` replay blocking, client/server clock-skew detection (`> 60s`), exponential lockout (`15 min` up to `24 h` after 5 failed attempts), and mints the 15-minute `__Host-mama_elevated` `HttpOnly` cookie.
5. **Offline Parent Gate (`offlineGateCrypto.ts`):** Parents optionally enroll a platform **WebAuthn Passkey** (`userVerification: "required"`) and/or a separate local 6-digit **Offline PIN** (`PBKDF2-SHA256`, `210,000` iterations, 16-byte CSPRNG salt, constant-time byte comparison, 5-attempt / 15-minute local lockout)—never storing the Google Authenticator TOTP secret on device storage.
6. **5-Tab Parent Console (`ParentConsoleView.tsx`):**
   - **Children (`1–5` siblings):** Create/edit age (`4/5/6`), avatar, up to 5 preferred languages, enabled modules, and daily cap (`1–30 min`).
   - **Timer & Calm Controls:** Live `TimerLedger` progress, instant Pause/Resume, and TOTP-elevated same-day cap overrides.
   - **Book Studio:** Camera/PDF upload -> EXIF-strip badge -> extracted `ConceptCardV1` pills (`objects`, `phonics_cues`, `counting_motifs`, 30d expiry) + 1-tap card delete.
   - **Safety Queue:** Inspect `QUARANTINED` scenes/packs with rubric reasons & confidence, and 1-tap **Approve** or **Reject**.
   - **Privacy & Security:** Consent toggles, active device sessions + **Revoke All Sessions**, Offline Passkey/PIN setup, and TOTP-elevated **1-Tap Delete Child** / **Delete Family Account**.

### 6.2 Swimlane B — Zero-Reading Child Play Loop & Calm Soft-Wrap

1. **Sibling Card Launcher (`ChildAvatarLauncher.tsx`):** Visual avatar cards (`avatar_mango`, `avatar_lotus`, etc.) with zero child passwords, emails, or external links.
2. **26-Theme Stepping-Stone Journey Road (`ThemeJourneyRoad.tsx`):** Winding visual path showing today's 6 micro-scenes as tactile stepping stones with a single giant **Play** button.
3. **Scene Auto-Speak & Guided Play (`ChildPlayView.tsx`):**
   - Automatically speaks Mama's regional prompt on scene entry (`voicePlayer.ts` -> `/v1/public/tts` with Web Speech fallback) synchronized with `MamaMascot` visemes.
   - Age-4 children see the animated `HandHintOverlay` demonstrating the exact tap, drag, sort, or stroke gesture.
4. **Playful Mistake Coaching (Zero Harsh Failure States):** An incorrect tap, drop, or trace never triggers a red X, buzzer, or score penalty. Instead, Mama switches to `encouraging`, speaks the localized `gentle_retry_cue`, and illuminates the target with a warm spotlight pulse.
5. **Unhurried High-Five Celebration:** Scene completion plays `completion_stamp_chime.wav` (`<= -16 LUFS`) and an unhurried celebration card—no countdown pressure or addictive `"one more round"` prompts.
6. **Soft-Wrap Lullaby & Calm Completion (`SOFT_WRAP` -> `LOCKED`):**
   - Entering the final `120 s` window transitions Mama to `soft_wrap_wave` and fades in the gentle C-major pentatonic `soft_wrap_lullaby.wav` while allowing the current `wrap_safe=True` scene to finish naturally without cutting off mid-sentence.
   - At `LOCKED` (or pack completion), displays a calm *"See You Tomorrow! / उद्या भेटूया! / நாளை சந்திப்போம்!"* stamp. Exiting Child Mode requires a **2-second continuous press-and-hold** on `ParentHoldLockPill` followed by the Parent Gate challenge.

---

## 7. API Surface, Strict Schemas, Rate Limiting, Two-Plane IAM & Verification

![Two-Plane IAM, Session Security, 4-Tier Rate Limits & DPDP Compliance Architecture](../diagrams/06_security_dpdp_iam_matrix.png)

### 7.1 Two-Plane IAM & Cookie/CSRF Security Model

| Security Control | Plane A — Builder Admin (`/internal/builder/*`) | Plane B — Parent & Family (`/v1/*`) | Internal Service Mesh (`/internal/worker/*`, `/a2a/*`) |
| :--- | :--- | :--- | :--- |
| **Identity Credential** | Google-signed OIDC Bearer token matching `BUILDER_ALLOWED_PRINCIPALS` | `__Host-mama_session` HMAC-SHA256 `HttpOnly; Secure; SameSite=Strict` cookie (or mobile Bearer token) | Keyless Cloud Run / Cloud Tasks Service Account OIDC token |
| **Step-Up 2FA / Gate** | Cloud IAM policy + audit logging | `__Host-mama_elevated` (15m RFC 6238 TOTP window) for profile/delete/override mutations; `TotpStatus.ACTIVE` required for paid AI | `REQUIRE_INTERNAL_OIDC=true` bearer verification + Cloud Run `--ingress=internal` |
| **Cross-Plane Isolation** | Rejects Plane B parent tokens (`403`) | Rejects Plane A builder claims (`403 WRONG_AUTH_PLANE`) & cross-family IDs (`403 TENANT_ISOLATION_VIOLATION`) | Not routable from API Gateway OpenAPI spec |
| **Browser CSRF Defense** | Bearer-only (no ambient cookies) | Mutating cookie requests (`POST`/`PUT`/`PATCH`/`DELETE`) require `Sec-Fetch-Site` in `{"same-origin", "none"}` **AND** constant-time `X-Mama-CSRF` HMAC match | Server-to-server OIDC only |

### 7.2 Complete HTTP, WebSocket & A2A API Surface

| Method & Path | Plane / Role | Auth & Step-Up Requirement | Rate-Limit Bucket | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET /healthz` | All roles | Public probe | Exempt | Cloud Run liveness/readiness & region metadata |
| `GET /v1/public/client-config` | `api` | Public | `ip_general` | Returns `{google_web_client_id, app_version, supported_languages, modules}` |
| `POST /v1/public/tts` | `api` | Public (`<= 220` chars) | `ip_general` | 4-tier regional female SSML TTS (`Cache-Control: public, max-age=86400`) |
| `POST /v1/parent/auth/google` | `api` (Plane B) | Google OIDC `id_token` + `Sec-Fetch-Site` | `ip_auth` + `parent_api` | Verifies Google Web Sign-In, sets `__Host-mama_session`, returns CSRF token |
| `GET /v1/parent/auth/me` | `api` (Plane B) | Session cookie / Bearer | `ip_auth` | Returns `{authenticated, family_id, csrf_token, totp_enrolled, totp_elevated}` |
| `POST /v1/parent/auth/logout` | `api` (Plane B) | Session + CSRF | `ip_auth` | Revokes `ParentAuthSessionV1` and clears both `__Host-` cookies |
| `POST /v1/parent/totp/enroll` | `api` (Plane B) | Parent session + CSRF | `ip_auth` + `parent_api` | One-time RFC 6238 TOTP setup + 8 PBKDF2 backup codes (`409` if already `ACTIVE`) |
| `POST /v1/parent/totp/verify` | `api` (Plane B) | Parent session + CSRF | `ip_auth` + `totp_verify` | Verifies 6-digit TOTP (replay-locked), mints 15m `__Host-mama_elevated` cookie |
| `POST /v1/parent/totp/recover` | `api` (Plane B) | Parent session + CSRF | `ip_auth` + `parent_api` | Consumes 1 single-use backup code to rotate TOTP enrollment |
| `GET /v1/parent/sessions` | `api` (Plane B) | Parent session | `parent_api` | Lists tracked `ParentAuthSessionV1` devices for the family |
| `POST /v1/parent/sessions/revoke-all` | `api` (Plane B) | Parent session + CSRF | `parent_api` | Advances `tokens_valid_after` watermark, revoking all family sessions |
| `POST /v1/parent/consent` / `GET` | `api` (Plane B) | Parent session (+ CSRF on POST) | `parent_api` | Records / lists immutable DPDP `ConsentReceiptV1` VPC receipts |
| `POST /v1/parent/children` | `api` (Plane B) | **TOTP Elevated** + VPC + CSRF | `parent_api` | Creates `AES-256-GCM` encrypted sibling `ChildProfileV1` (`max 5`) |
| `GET /v1/parent/children[/{id}]` | `api` (Plane B) | Parent session | `parent_api` | Lists / fetches tenant-verified decrypted `ChildProfileV1` in RAM |
| `PUT\|PATCH /v1/parent/children/{id}` | `api` (Plane B) | **TOTP Elevated** + CSRF | `parent_api` | Updates child age, languages, modules, or `1..30 min` cap |
| `DELETE /v1/parent/children/{id}` | `api` (Plane B) | **TOTP Elevated** + CSRF | `parent_api` | Cascading DPDP erasure of a single child across all collections |
| `DELETE /v1/parent/account` | `api` (Plane B) | **TOTP Elevated** + CSRF | `parent_api` | Cascading DPDP erasure of entire family tenant + clears cookies |
| `GET /v1/timer/{child_id}` | `api` (Plane B) | Parent session | `parent_api` | Returns authoritative IST `TimerLedger` + `X-Timer-Lease-*` headers |
| `POST /v1/timer/heartbeat` | `api` (Plane B) | Parent session + CSRF | `timer_heartbeat` | Monotonic heartbeat + `20s` anti-refresh lease + `LOCKED` Cloud Task hook |
| `POST /v1/timer/pause` | `api` (Plane B) | Parent session + CSRF | `parent_api` | Pauses or resumes active child timer lease |
| `POST /v1/timer/override` | `api` (Plane B) | **TOTP Elevated** + CSRF | `parent_api` | Same-day parent cap adjustment (`1..30 min`) |
| `GET /v1/evergreen/manifest` | `api`, `worker` | Public / Internal | `ip_general` | Returns 540-pack `EvergreenCatalogManifestV1` with SHA-256 entries |
| `GET /v1/evergreen/packs/{age}/{day}` | `api`, `worker` | Public / Internal | `ip_general` | Fetches unhydrated template `DailyPackV1` (`{{CHILD_NAME}}` intact) |
| `GET /v1/evergreen/child/{id}/today` | `api` (Plane B) | Parent session | `packs_api` | Serves RAM-hydrated ADK personalized pack or Evergreen 540 fallback |
| `POST /v1/voice/live-token` | `api` (Plane B) | Parent + **Active TOTP** + VPC + CSRF | `voice_live_token` | Mints `uses=1`, `60s` handshake ZDR `gemini-4-live` WebSocket token |
| `DELETE /v1/voice/live-token/{sid}` | `api` (Plane B) | Parent session + CSRF | `parent_api` | Immediately revokes active child live voice session slot |
| `POST /v1/books/upload-url` | `api` (Plane B) | Parent + **Active TOTP** + CSRF | `books_upload_*` | Mints `24h`-TTL scoped `uploads-quarantine/{family_id}/{job_id}` slot |
| `POST /v1/books/ingest` | `api` (Plane B) | Parent + **Active TOTP** + CSRF | `books_upload_*` | Magic-byte check, RAM EXIF strip, `gemini-helium` -> `30d` `ConceptCardV1` |
| `GET\|DELETE /v1/books/concept-cards` | `api` (Plane B) | Parent session (+ CSRF on DELETE) | `parent_api` | Lists active `ConceptCardV1` records or 1-tap deletes a card |
| `GET /v1/parent/quarantine` & `POST .../review` | `api` (Plane B) | Parent session (+ CSRF on POST) | `parent_api` | Lists `QUARANTINED` AI items & records 1-tap parent Approve/Reject |
| `GET /.well-known/agent-card.json` & `POST /a2a` | `parent-agent` | Internal Cloud Run OIDC | Internal | Standard **A2A v1.4** discovery card & JSON-RPC `ParentGateA2AExecutor` |
| `POST /internal/worker/plan-pack` | `worker` | Internal Cloud Run OIDC | Internal | Executes bounded ADK + A2A daily pack synthesis |
| `POST /internal/builder/*` & `GET /metrics` | `api` (Plane A) | Builder IAM OIDC allowlist | `builder_api` | Tenant suspend/activate, plan/quota overrides, AI budget ceiling, 429 metrics |

### 7.3 Strict Cross-Stack Data Contracts (`Pydantic v2` / `TypeScript` / `Kotlin`)

All 21 domain models in `src/contracts/models.py` enforce `ConfigDict(extra="forbid")` (rejecting unknown fields with `422`), export canonical JSON Schemas (`export_all_json_schemas`), and mirror strict TypeScript (`web/src/types/contracts.ts`) and Kotlin (`android/...`) types:

- **Identity, Consent & Security:** `ConsentReceiptV1`, `FamilySettingsV1`, `ChildProfileV1`, `TotpEnrollmentV1`, `ParentAuthSessionV1`
- **Curriculum & Multimodal Stage:** `DailyPackV1`, `PackScene`, `InteractionSpec` (`TapSpec | DragDropSpec | SortSpec | TraceSpec | VoiceTurnSpec`), `AssetRef`, `AnimationCue`, `MusicCue` (`loudness_lufs <= -14.0`), `VideoCue` (`autoplay: Literal[False]`), `EvergreenCatalogManifestV1`, `EvergreenPackEntry`
- **Book Studio, Agents & Safety Gate:** `BookIngestionJobV1`, `ConceptCardV1` (`source_ngram_hashes`), `MasteryBriefV1`, `LiveUiToolCallV1`, `ParentAuditEvent`, `A2AParentGateTaskV1`, `A2AParentGateResultV1`
- **Timers, Quotas & Zero-PII Telemetry:** `TimerLedger`, `UsageQuotaLedgerV1`, `RateLimitPolicyV1`, `TelemetryEventV1` (validator rejects `FORBIDDEN_TELEMETRY_KEYS`: `ad_id`, `aaid`, `gaid`, `idfa`, `display_name`, `child_name`, `real_name`, `email`, `phone`, `raw_audio`, `transcript`)

### 7.4 Four-Tier `HTTP 429` Rate Limiting, Plan Quotas & Global Spend Circuit-Breaker

`SlidingWindowRateLimiter` (`src/quotas/rate_limiter.py`) and `quota_service.py` protect both families and cloud budgets across 4 concentric defense tiers, always returning RFC-compliant `Retry-After`, `X-RateLimit-Limit`, and `X-RateLimit-Remaining` headers:

| Defense Tier | Policy / Ledger Key | Enforced Ceiling & Window | Behavior on Breach |
| :--- | :--- | :--- | :--- |
| **Tier 1: Anonymous Edge / IP** | `ip_general` / `ip_auth` | `60 req / 60s` general; `10 req / 60s` on `/v1/parent/auth*` & `/totp*` | `HTTP 429` + Cloud Armor WAF edge throttling |
| **Tier 2: Credential & Brute-Force** | `totp_verify` | `5 req / 900s` + per-enrollment exponential lockout (`900s` -> `86,400s` max) | `HTTP 429 TOTP_LOCKED` + `Retry-After` + telemetry alert |
| **Tier 3: Route & Concurrency Caps** | `voice_live_token`, `books_upload_*`, `timer_heartbeat`, `parent_api`, `packs_api` | Voice: `6 / 900s` + **`max_concurrent = 1`**; Books: `3 / hr` & `5 / day`; Heartbeat: `4 / 60s`; Parent/Packs/Builder: `30 / 60s` | `HTTP 429 RATE_LIMIT_EXCEEDED` / `CONCURRENCY_LIMIT_EXCEEDED` |
| **Tier 4: Daily Plan Quotas & Global AI Spend Circuit-Breaker** | `UsageQuotaLedgerV1` (`FREE` / `STANDARD` / `PREMIUM`) + `global_state/ai_budget` | `FREE`: `180s` voice, `1` book, `1` custom pack/day; `STANDARD`: `600s` / `3` / `3`; `PREMIUM`: `1800s` / `5` / `10`; Global ceiling: **`50,000,000` micros (`$50/day` IST)** | Opens AI circuit-breaker cleanly; **gracefully serves Evergreen 540-pack & offline touch choices** so children are never disrupted |

### 7.5 Automated Verification & Secret-Zero Audit Summary

Every build and deployment gates on deterministic automated verification across backend, frontend, curriculum catalog, and repository hygiene:

| Verification Suite | Command | Verified Coverage & Result |
| :--- | :--- | :--- |
| **Python Backend, Security, ADK/A2A, Live4 & Catalog Suite** | `uv run pytest -q` | **`136 passed, 0 failed`** — `__Host-` cookies & CSRF double-guard, TOTP replay/lockout/one-time enroll, `GcsAtomicStorageBackend` 412 CAS retries & cascades, `AES-256-GCM` AAD isolation, `20s` anti-refresh timer lease, EXIF/PDF-bomb guards, 5-gram copyright gate, `gemini-4-live` ZDR/`uses=1`/`60s` TTL, 9 regional female voices + SSML TTS, and `540`-pack / `29,160`-prompt script & conversational purity |
| **PWA Shell, Offline Catalog & Child/Parent UI Suite** | `npm --prefix web test` | **`11 / 11 passed`** (`Vitest`) — Service Worker `/v1/*` network-only bypass, gzip catalog IndexedDB hydration, Age-4 zero-reading UI, 9 regional Mama SVG styles, and Offline PIN `PBKDF2-SHA256` crypto |
| **Secret-Zero & Vite Bundle Policy Gate** | `uv run python scripts/check_secrets.py --all` | **`0 findings` (`exit 0`)** — Scans full repo for private keys, GCP SA JSONs, `AIza`/`ya29`/`ghp_` tokens, high-entropy secret assignments, and enforces `POLICY-VITE-SECRET-ENV` blocking any `VITE_*(SECRET\|KEY\|TOKEN\|PASSWORD)` exposure in `web/` |
| **Live Cloud Run Gen2 & Edge Smoke Verification** | `https://34.144.217.158.sslip.io/healthz` & `/v1/public/tts` | **`HTTP 200 OK`** in `asia-south1` (`gdp-event-hrtrj7`) with strict CSP/HSTS headers, `Cache-Control: no-store` on API routes, and live regional female neural MP3 synthesis |
