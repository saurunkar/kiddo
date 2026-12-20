<div align="center">

![Mama — Multilingual Voice & Touch Early Learning (Ages 4–6)](submission/mama_kaggle_thumbnail_1120x560.png)

# Mama Educator (`v1.4.0`)

**Multilingual Voice & Tactile Early-Learning Companion for Indian Families (Ages 4–6)**

[![Live Production App (HTTPS LB + TLS)](https://img.shields.io/badge/Live_App_(HTTPS_LB)-34.144.217.158.sslip.io-16a34a?style=for-the-badge)](https://34.144.217.158.sslip.io/)
[![Live API Gateway](https://img.shields.io/badge/API_Gateway-mama--gw_(ACTIVE)-0284c7?style=for-the-badge)](https://mama-gw-46r86g8t.an.gateway.dev/)
[![Narrated Demo Video](https://img.shields.io/badge/Demo_Video-81s_1080p_MP4-ea580c?style=for-the-badge)](submission/mama_demo_video.mp4)
[![Technical Architecture Markdown](https://img.shields.io/badge/Architecture_Spec-Markdown-4f46e5?style=for-the-badge)](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.md)
[![Technical Architecture PDF](https://img.shields.io/badge/Whitepaper-14--Page_Illustrated_PDF-dc2626?style=for-the-badge)](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.pdf)

**GCP Region:** `asia-south1` (Mumbai, India) · **9 Indian Languages & Home Code-Mixes** · **540 Offline-Ready Packs** · **DPDP 2023 & Google Play Families Compliant**

</div>

---

## Quick Links for Judges

- **Live Production PWA (Global External HTTPS Load Balancer + Managed TLS):** <https://34.144.217.158.sslip.io/>
- **Live GCP API Gateway Edge (Keyless OIDC -> Cloud Run Gen2 `asia-south1`):** <https://mama-gw-46r86g8t.an.gateway.dev/>
- **Watch / Download 81-Second Narrated 1080p Demo Video (`39.8 MB`):** [`submission/mama_demo_video.mp4`](submission/mama_demo_video.mp4)
- **14-Page Technical Architecture & Engineering Specification:** [`Markdown`](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.md) · [`Illustrated PDF`](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.pdf)
- **Kaggle Card Thumbnail (`560×280` exact):** [`submission/mama_kaggle_thumbnail_560x280.png`](submission/mama_kaggle_thumbnail_560x280.png)

---

## 10-Second Judge Quickstart (Zero Sign-Up Needed!)

1. Open **<https://34.144.217.158.sslip.io/>** on mobile or desktop.
2. Optionally inspect the inline **Privacy Policy**, **Terms & Conditions**, and **Data Retention & Processing** popups (`Read & Close`), then **tick the pre-start consent checkbox**.
3. Click **`Try Offline Preview`** to jump straight into a pre-loaded Indian sibling family in volatile browser RAM (zero personal data required):
   - **Aarav (`Age 4` · `Hinglish`)** — *100% Zero-Reading Picture Mode* with oversized cards, animated `👆` hand coach, rising marimba counting chimes, and zero multi-word text labels.
   - **Ananya (`Age 5` · `मराठी mr-IN`)** — *Pure Marathi Devanagari* with Paithani **Mama** (`मामा`), expressive neural female Marathi voice, playful context-aware mistake coaching + golden target spotlights, and multi-stroke Devanagari tracing.
   - **Karthik (`Age 6` · `Tanglish / தமிழ்`)** — *Emergent Early Reader Mode* with Wonder Combine Lab magic reactions, 3-beat story sequencing, and active voice turns.
4. **Test Kid-Persona Interactions:**
   - Tap **Mama's avatar** while idle to hear a playful giggle & wink!
   - Intentionally tap a wrong distractor card 2–3 times to hear **rotating, context-aware playful coaching hints** and see **golden spotlight rings** highlight the right target!
   - Complete any scene to enter the **unhurried High-Five Celebration Stage (`🙌 ▶`)** that waits for Mama's full voice cheer before advancing.
   - Press-and-hold the top-right **`Parent Lock` pill for 2 seconds** to test the offline PBKDF2-SHA256 / WebAuthn Parent Gate and explore the **5-Tab Parent Console** (Sibling Profiles, Book Studio Vision Upload, 1-Tap Safety Queue, Progress & Quotas, and DPDP Privacy Controls).

---

## Product Walkthrough Gallery (`1920×1080`)

### 1. Nine Regional Female Mama Personas & Pure Indian Scripts
![9 Regional Female Mama Styles & Pure Indian Scripts](submission/gallery/01_hero_9_regional_mamas.png)

### 2. Minimal Consent-Gated Entry & DPDP Legal Transparency Popups
![Minimal Pre-Login & DPDP Read & Close Legal Popups](submission/gallery/02_clean_dpdp_consent_entry.png)

### 3. Age 4 Zero-Reading Picture Play & Animated Hand Coach
![Age 4 Zero-Word Picture Play & Animated Hand Coach](submission/gallery/03_age4_zero_reading_hand_coach.png)

### 4. Playful Context-Aware Mistake Coaching & Golden Target Spotlights
![Playful Context-Aware Mistake Hints & Golden Target Spotlight](submission/gallery/04_marathi_playful_mistake_spotlight.png)

### 5. Unhurried High-Five Celebration Stage & Wonder Combine Lab Magic
![Unhurried High-Five Celebration & Wonder Combine Lab Magic](submission/gallery/05_unhurried_highfive_wonder_lab.png)

### 6. Multi-Stroke Indic Letter Tracing & `asia-south1` Security Posture
![Multi-Stroke Indic Letter Tracing & Gemini 4 + GCP asia-south1 Security Architecture](submission/gallery/06_multistroke_indic_trace_architecture.png)

---

## Technical Architecture & Engineering Diagrams (`1920×1080`)

> Full deep-dive specification: [`submission/docs/MAMA_TECHNICAL_ARCHITECTURE.md`](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.md) · [`submission/docs/MAMA_TECHNICAL_ARCHITECTURE.pdf`](submission/docs/MAMA_TECHNICAL_ARCHITECTURE.pdf)

### 1. Product, AI & 540-Pack Curriculum Mindmap
![Product, AI & Curriculum Mindmap](submission/diagrams/01_product_curriculum_mindmap.png)

### 2. GCP `asia-south1` Cloud Run Gen2 & Gemini 4 System Architecture
![GCP asia-south1 & Gemini 4 System Architecture](submission/diagrams/02_system_cloud_architecture.png)

### 3. End-to-End Data Flow, Envelope Encryption & Privacy TTL Boundaries (DFD)
![End-to-End Data Flow & Privacy/TTL Boundary Diagram](submission/diagrams/03_data_flow_privacy_dfd.png)

### 4. Dual-Swimlane User Flow (Parent Lifecycle & Zero-Reading Child Play Loop)
![Dual-Swimlane User Flow](submission/diagrams/04_user_flow_parent_and_child.png)

### 5. Multi-Agent ADK Pack Planner, A2A Safety Gate & Neural Voice Pipeline
![Multi-Agent ADK Pack Planner, A2A Safety Gate & Voice Pipeline](submission/diagrams/05_ai_safety_a2a_pipeline.png)

### 6. Two-Plane IAM, Session Security, 4-Tier Rate Limits & DPDP Matrix
![Two-Plane IAM, Session Security, 4-Tier Rate Limits & DPDP Compliance Architecture](submission/diagrams/06_security_dpdp_iam_matrix.png)

---

## Gemini 4, Agentic ADK/A2A & Neural Speech Stack

| Capability | Model / Service | Key Engineering Controls |
| :--- | :--- | :--- |
| **Real-Time Child Voice Turns** | `gemini-4-live` (`v1beta` `BidiGenerateContentConstrained`) | Single-use (`uses=1`, `60s` handshake TTL) ephemeral tokens bounded by `min(timer_remaining_sec, 300)`; **9 distinct cozy female voices** (`Aoede`, `Leda`, `Kore`, `Zephyr`, `Callirrhoe`, `Despina`, `Vindemiatrix`, `Autonoe`, `Sulafat`); ZDR (`session_resumption=None`); UPPERCASE `thinking_level`; 4 `NON_BLOCKING` UI tools; active-only `16 kHz` mic capture with `<=4B` zero-PCM filtering. |
| **Book Studio Multimodal Vision** | `gemini-helium` (`v1beta`, `store=False`) | Parent-uploaded book photos/PDFs (`<=15 MB`, `<=20` pages) undergo magic-byte validation, PDF-bomb defense, and in-RAM EXIF/GPS stripping before extracting TTL-scoped (`30d`) `ConceptCardV1` motifs (`<5%` SHA-256 5-gram copyright overlap guard; `24h` raw GCS quarantine lifecycle deletion). |
| **Multi-Agent Curriculum & Safety Gate** | `google-adk` (`SequentialAgent` / `LoopAgent`) + `a2a-sdk` | `mama-curriculum-worker` synthesizes personalized `DailyPackV1` candidates; `mama-parent-agent` enforces deterministic + semantic child-safety checks (`<=90/120/180s` age scene caps, zero PII/URLs/dark patterns, max 2 bounded retries -> `APPROVED` vs `QUARANTINED` 1-tap parent queue with instant Evergreen fallback). |
| **Expressive 9-Language Curriculum TTS** | Google Cloud TTS v1 (`ssmlGender: "FEMALE"`) + `gemini-3.8-flash-lite-tts` | `POST /v1/public/tts` wraps XML-escaped prompts in child-directed SSML prosody (`rate="92%"`, `pitch="+1.5st"`, natural `220ms` punctuation breaks), backed by a 512-entry SHA-256 server LRU cache, client Blob cache, and male-voice-blocklisted browser fallback. |
| **Evergreen Media Studio Specs** | `gemini-nano-banana-3`, `gemini-omni-1.2-flash`, `lyria-4` | Content-addressed layered SVG sprites, bounded `3–15s` action-triggered micro-videos (`autoplay=false`), and calm instrumental pentatonic audio cues (`soft_wrap_lullaby.wav`, `completion_stamp_chime.wav`). |

---

## Repository Structure

| Path | Purpose |
| :--- | :--- |
| `src/main.py` & `src/config.py` | Unified Cloud Run Gen2 FastAPI entrypoint (`SERVICE_ROLE=api \| worker \| parent-agent \| all`), strict CSP/HSTS/Permissions-Policy middleware, public `/v1/public/*` routes, and traversal-guarded static PWA/catalog serving. |
| `src/auth/` | Two-Plane IAM (`BuilderPrincipal` OIDC vs `ParentPrincipal` Google Sign-In + HMAC-SHA256 `__Host-mama_session` & 15m `__Host-mama_elevated` `HttpOnly` cookies + `Sec-Fetch-Site` / `X-Mama-CSRF` double-guard + RFC 6238 TOTP 2FA). |
| `src/storage/` | `AES-256-GCM` tenant-AAD PII envelope encryption (`crypto.py`) and atomic optimistic-concurrency GCS JSON store (`gcs_backend.py` using `if_generation_match` CAS retries + cascading DPDP erasure). |
| `src/evergreen/` & `catalog/evergreen_v1/` | Deterministic 540-pack curriculum generator across 26 Indian weekly themes, 8 modules, 3 age bands, and 9 languages (`29,160` script-pure prompts + SHA-256 `manifest.json`). |
| `src/live_voice/` | `gemini-4-live` constrained session manager (`live4_service.py`) and 9-language SSML female speech synthesizer (`tts_service.py`). |
| `src/book_ingest/`, `src/pack_planner/`, `src/parent_agent/`, `src/agents/` | EXIF-stripping book sanitizer, `gemini-helium` concept extractor, `google-adk` pack planner, and `a2a-sdk` Parent Safety Gate evaluator & quarantine store. |
| `src/timer/` & `src/quotas/` | Server-authoritative `20s` anti-refresh daily timer lease (`ACTIVE` -> `SOFT_WRAP` -> `LOCKED`, `1–30 min/day`), 4-tier `HTTP 429` rate limiters, and `$50/day` global AI spend circuit-breaker. |
| `web/` | React 19 + TypeScript + Vite + Tailwind v4 Mobile PWA (`ChildAvatarLauncher`, `ThemeJourneyRoad`, `MamaMascot`, 5 tactile/voice engines, `HandHintOverlay`, `LegalPoliciesModal`, and 5-tab `ParentConsoleView`). |
| `android/` | Native Android (`Kotlin` + `Jetpack Compose`) companion skeleton with `AD_ID` explicitly stripped (`tools:node="remove"`), `EncryptedSharedPreferences`, and mirrored 540-pack offline catalog. |
| `infra/`, `Dockerfile`, `cloudbuild.yaml` | Multi-stage non-root (`uid 10001`) `Dockerfile`, secret-gated `cloudbuild.yaml`, OpenAPI 2.0 API Gateway specs, Cloud Armor WAF policy, and turnkey idempotent `deploy_asia_south1.ps1` / `.sh`. |
| `scripts/check_secrets.py` & `tests/` | Pure-Python entropy/pattern/policy secret scanner (`--all`, `--staged`, `--commits`) and comprehensive `136`-test `pytest` suite. |
| `submission/` | Kaggle `560×280` & `1120×560` thumbnails, `81s` narrated `1080p` demo video (`mama_demo_video.mp4`), 6 annotated UI gallery slides, 6 architecture/DFD/flow diagrams, and 14-page `MAMA_TECHNICAL_ARCHITECTURE.pdf`. |

---

## Local Development & Automated Verification

### Prerequisites
- Python `3.12+` with [`uv`](https://docs.astral.sh/uv/)
- Node.js `22+` with `npm`

### 1. Install, Lint, Test & Build Frontend PWA
```powershell
npm --prefix web ci
npm --prefix web run lint      # Strict TypeScript check (tsc --noEmit -> 0 errors)
npm --prefix web test          # 11/11 unit tests (voicePlayer, offlineCatalog, female voice selector, bootstrap consent gate)
npm --prefix web run build     # Production Vite bundle -> web/dist/
```

### 2. Run Backend Security, Language-Purity & E2E Test Suite
```powershell
uv sync --frozen
uv run python scripts/check_secrets.py --all   # 0 findings (entropy, key patterns, VITE_ env policy, AD_ID removal)
uv run pytest -q                               # 136 passed (includes 29,160 prompt purity checks, TOTP/CSRF, CAS storage, A2A gate)
```

### 3. Run Locally (`http://127.0.0.1:8080`)
```powershell
$env:MAMA_ENV = "dev"
uv run uvicorn src.main:app --host 127.0.0.1 --port 8080
```

---

## Turnkey Keyless GCP Deployment (`asia-south1`)

`infra/deploy_asia_south1.ps1` (Windows PowerShell) and `infra/deploy_asia_south1.sh` (POSIX Bash) provision the complete production stack idempotently using **Workload Identity / ADC only** (zero service account JSON keys):

```powershell
# Provisions APIs, Artifact Registry, UBLA/PAP GCS buckets + 24h quarantine lifecycle,
# Firestore (default) in asia-south1, 4 least-privilege Service Accounts, regional Secret Manager
# keys, keyless Cloud Build -> immutable sha256 digest -> 3 Cloud Run Gen2 services ->
# API Gateway (mama-gw) + Global External HTTPS Load Balancer + Managed SSL:
.\infra\deploy_asia_south1.ps1 -ProjectId "gdp-event-hrtrj7" -Region "asia-south1" -Tag "v1-4-0"
```

---

## Security, Privacy & Compliance Guarantees

| Standard / Control | Enforced Implementation |
| :--- | :--- |
| **India DPDP Act 2023** | Pre-start Privacy/Terms/Retention notice + explicit `ConsentReceiptV1` (`allow_real_name`, `allow_book_uploads`, `allow_live_voice`), `asia-south1` data residency, `AES-256-GCM` PII encryption, `24h`/`30d` upload TTLs, and 1-tap cascading child/family deletion (`DELETE /v1/parent/account`). |
| **Google Play Families Policy** | Zero `com.google.android.gms.permission.AD_ID`, zero third-party analytics/ad SDKs, zero external links in Child Mode, 2-second press-and-hold + TOTP/WebAuthn/PBKDF2 Parent Gate, and calm daily screen-time caps (`1–30 min`) with `SOFT_WRAP` lullaby and zero streak dark patterns. |
| **Secret-Zero Supply Chain** | Keyless ADC/WIF builds, non-root `uid 10001` multi-stage runtime image with zero secret `ARG`/`ENV`, Secret Manager runtime mounts (`gemini-api-key`, `mama-pii-key`, `mama-cookie-secret`), pre-commit/pre-push hooks, Cloud Build Step 0 gate, and GitHub Actions secret scanning. |
