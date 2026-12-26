# VoltBay Site Planner — Phased Implementation Prompts & Model Guide

Use these ready-to-paste prompts to build the **VoltBay Site Planner** cleanly across fresh Antigravity conversations.

## How to Run Multi-Conversation Builds Cleanly

1. **One phase = one fresh conversation** (keeps context sharp and avoids earlier planning noise).
2. **Every phase updates `docs/PROGRESS.md` and leaves tests passing** before you commit to Git and start the next chat.
3. **Model & Thinking Level Quick Guide:**
   - **Gemini Neon (`High`):** Use for foundational architecture, PostGIS spatial logic, state machines, offline-first PWA sync, and tricky backend edge cases.
   - **Gemini Helium (`High`):** Use for fast, well-specified CRUD, forms, UI panels, and standard vertical slices once the schema and API contracts are locked.
   - **Orchestrator (`Neon`):** Great for large multi-file full-stack/UI phases (Neon plans the structure; Helium executes the files rapidly).
   - **Gemini Neon (`Extra` / `xhigh`):** Reserve for final end-to-end security, data-integrity, and edge-case audits (Phase 6).

| Phase | Scope | Recommended Model | Can Run In |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Repo Foundation, Docker (PostGIS + Media Volume), Schema, Nairobi Seed Data & Auth | **Gemini Neon (High)** | Current chat or new chat |
| **Phase 2** | Core Backend API, PostGIS Spatial Engine, Rubric Math & Stage-Gate Logic | **Gemini Neon (High)** | New chat |
| **Phase 3** | Desktop Web App: MapLibre Map View, Candidate Workspace, Scoring & Investor View | **Orchestrator (Neon)** *(or **Gemini Helium (High)**)* | New chat |
| **Phase 4** | Contracts/Leases, Kenya Permits (KPLC/EPRA/NEMA/County), Doc Vault & Inventory Handoff | **Gemini Helium (High)** *(or **Gemini Neon (Medium)**)* | New chat |
| **Phase 5** | Guided Offline-First Mobile PWA (`/scout`), Voice AI Extraction & PVGIS/OSM Auto-Enrichment | **Gemini Neon (High)** | New chat |
| **Phase 6** | AI Comparison Memo, Pipeline Chaser, Security/Edge-Case Audit & Tailscale Deployment | **Gemini Helium (High)** for features → **Gemini Neon (Extra / xhigh)** for final audit | New chat |
| **Optional Parallel** | Pilot #1 Vocational School Session & Unit Economics Logger | **Gemini Helium (High)** | Separate parallel chat |

---

## Phase 1 Prompt — Repo Foundation, Docker, PostGIS Schema, Seed Data & Auth

> **Recommended Model:** `Gemini Neon (High)`

```markdown
Read `docs/site-planner-requirements.md` and `docs/site-planner-data-model.md` in full before writing any code.

Implement **Phase 1 (Foundation, Database, Seed Data & Auth)** for the VoltBay Site Planner in this workspace:

1. **Monorepo Structure:**
   - `backend/`: Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + GeoAlchemy2 + Alembic + Pydantic v2 + pytest, plus a clean `StorageBackend` abstraction (`local` disk volume default + `s3` boto3/R2 adapter selectable via `STORAGE_BACKEND` env var).
   - `frontend/`: Vite + React + TypeScript + React Router + Tailwind CSS (minimal placeholder shell + health check page for now, ready for `vite-plugin-pwa`).
   - `docker-compose.yml`: PostgreSQL 16 + PostGIS (`postgis/postgis:16-3.4`) + named persistent media volume, plus `.env.example`.

2. **Database Schema & Migrations:**
   - Implement the complete `site_planner` schema from `docs/site-planner-data-model.md` using SQLAlchemy + GeoAlchemy2 and an initial Alembic migration (`alembic upgrade head`).
   - Include all GIST spatial indexes, unique constraints (including `(submitted_by, client_local_id)` on `scout_submissions` and `(candidate_id, rule_code)` on `knockout_checks`), and CHECK constraints.

3. **Realistic Nairobi Seed Script (`backend/app/seed.py`, idempotent):**
   - Seed `rubric_versions` (`v1.0-kenya`) with all 14 `rubric_criteria` (weights summing strictly to `100.00`) and their exact `1 / 3 / 5` anchor descriptions from the spec.
   - Seed 6 users (one per role: Admin, Acquisition Mgr, Field Scout, Engineer, Legal, Viewer).
   - Seed realistic Nairobi demo data:
     - 1 live Pilot site in `operational_sites_mirror` (Nairobi Vocational School Pilot).
     - 3 `demand_leads` (e.g., Kawangware, Kasarani, Embakasi boda stages with 08:00/13:00/18:00 counts).
     - 2 `search_rings` (1 Approved, 1 Proposed).
     - 4 `site_candidates` across the Approved ring (1 Green finalist, 1 Amber backup, 1 Draft intake, and 1 Rejected lot in the Graveyard layer with reason codes).
     - Sample knockouts, scores, 1 TSS, 1 conditional lease, and Kenya permit tasks (KPLC, EPRA, NEMA, Nairobi County, Public Health, Fire).

4. **Auth & RBAC Middleware (Tailscale-ready):**
   - Support two clean modes via env var `AUTH_MODE`:
     - `tailscale`: reads `Tailscale-User-Login` header and maps to `users.email`.
     - `jwt_dev`: lightweight signed JWT login endpoint (`/api/auth/login`) for local development and `/scout` PWA token auth.
   - Implement role-based permission dependency guards matching Section 3 of the requirements.

5. **Verification & Handoff:**
   - Run migrations, seed the database, verify `/api/health` + DB/storage connectivity + auth tests via `pytest`.
   - Create `docs/PROGRESS.md` summarizing the repo layout, how to run locally, env vars, and what Phase 1 completed.
```

---

## Phase 2 Prompt — Core Backend API, PostGIS Spatial Engine & Scoring Logic

> **Recommended Model:** `Gemini Neon (High)`

```markdown
Read `docs/PROGRESS.md`, `docs/site-planner-requirements.md`, and `docs/site-planner-data-model.md`.

Implement **Phase 2 (Core Backend API, Spatial Engine, Scoring & Stage Gates)** in `backend/`:

1. **Spatial & Core Domain Endpoints (`/api/v1/...`):**
   - `GET/POST/PATCH` for `organizations`, `demand_leads`, `search_rings` (including linking leads), and `site_candidates`.
   - `GET /api/v1/map/geojson`: Single optimized GeoJSON FeatureCollection (with query filters for layer visibility) returning Demand Leads, Search Rings, Active Candidates, Graveyard Lots, and `operational_sites_mirror` sites.
   - **PostGIS Spatial Checks:**
     - Automatic **50 m Graveyard proximity warning** whenever a candidate is created or its pin moves (returns matching rejected lots, distances, and historical reason codes).
     - Automatic **Search Ring cannibalization check** against `operational_sites_mirror` (`BUILDING`/`LIVE`) and other `APPROVED` Search Rings using `min_buffer_meters`.

2. **Stage 0 Hard Knockouts & Graveyard Workflow:**
   - Endpoints to record/update all 7 `knockout_checks` per candidate.
   - Enforce: failing any knockout marks `knockout_status = FAILED` and blocks advancing past `KNOCKOUT_REVIEW` (unless Admin applies `WAIVED_BY_ADMIN` with mandatory rationale).
   - Dedicated `POST /api/v1/candidates/{id}/reject` endpoint requiring structured `graveyard_reason_codes` + notes, and `POST /api/v1/candidates/{id}/reopen` preserving rejection history.

3. **Versioned 100-Point Scoring Engine & 3-Year Cost Delta:**
   - `GET /api/v1/rubrics/active` and `PUT /api/v1/candidates/{id}/scores` (batch upsert of 1–5 scores).
   - Server-side deterministic calculation of `provisional_score`, `score_completeness_pct`, `final_score` (only at 100% completeness), and `decision_tier` (`GREEN >= 80`, `AMBER 65–79.99`, `RED < 65`).
   - Server-side **3-Year Site Cost Delta** calculator in KES + USD (incorporating `extra_civil`, `grid_tiein`, `solar_bess_delta`, plus 36 months of rent accounting for `rent_free_grace_months` and `escalation_pct`/`escalation_interval_months` when a lease draft exists, falling back to `36 × asking_rent_monthly`).

4. **Stage-Gate State Machine & Immutable Audit Log:**
   - `POST /api/v1/candidates/{id}/transition` enforcing exit gates for `DRAFT_INTAKE → KNOCKOUT_REVIEW → SCORING_FIRST_VISIT → SHORTLISTED → LOI_SIGNED → SITE_LOCKED_4A → RTB_NTP_4B → GRADUATED_TO_INVENTORY`.
   - Write an `activity_audit_log` row on every stage transition, knockout change, score change, and Ring approval.

5. **Verification & Handoff:**
   - Write thorough `pytest` integration tests covering PostGIS proximity/cannibalization queries, normalized scoring math (all-3s = 60 Red, partial provisional normalization, all-5s = 100 Green), 3-year cost delta math, knockout blocking, and RBAC.
   - Update `docs/PROGRESS.md` with API endpoints and test results.
```

---

## Phase 3 Prompt — Desktop Web App, MapLibre GIS Map & Candidate Workspace

> **Recommended Model:** `Orchestrator (Neon)` *(or `Gemini Helium (High)`)*

```markdown
Read `docs/PROGRESS.md` and `docs/site-planner-requirements.md` (especially FR-1, FR-2, FR-4, FR-5, FR-9.1). Inspect the live FastAPI OpenAPI schema / routes in `backend/`.

Implement **Phase 3 (Desktop Web App, Interactive GIS Map & Scoring Workspace)** in `frontend/`:

1. **App Shell & Role-Aware UX:**
   - Clean, high-contrast operational dashboard (Vite + React + TypeScript + Tailwind CSS) with top/side navigation: **Map View**, **Search Rings**, **Candidates Pipeline**, **Graveyard**, and **Investor Summary**.
   - Dev role switcher / login screen when `AUTH_MODE=jwt_dev`; hide mutation controls automatically for `VIEWER` (Investor) role.

2. **Interactive GIS Map (`MapLibre GL JS` + OpenStreetMap / Satellite toggle):**
   - Centered on Nairobi by default with crisp layer toggles:
     - Live / Building Stations (from `operational_sites_mirror`)
     - Demand Leads (stages + bike counts)
     - Search Rings (rendered as true-scale radius circles / polygons, color-coded by status)
     - Candidate Pins colored by Decision Tier (`Green` / `Amber` / `Red` / `Unscored`)
     - Rejected / Graveyard Layer (toggleable, distinct muted skull/X pin with hover tooltip showing rejection reason & date)
   - Clicking any Ring or Candidate opens a sleek slide-over inspector drawer; include a **"Drop New Pin / Create Ring"** mode directly on the map with live cannibalization & 50 m Graveyard warning banners.

3. **Candidate Detail Workspace:**
   - Header showing stage stepper (`Draft → Knockouts → Scoring → Shortlisted → LOI → 4A Lock → 4B RTB → Inventory`), Provisional/Final Score badge + completeness progress bar, and Decision Tier pill.
   - **Knockouts Tab:** Interactive 7-rule Pass/Fail checklist with mandatory notes and one-click "Move to Graveyard" modal.
   - **100-Point Rubric Tab:** Grouped by Categories A–E showing exact weights, `1 / 3 / 5` anchor tooltips, `1–5` selector buttons, evidence notes, and instant recalculated score preview.
   - **Search Ring Side-by-Side Comparator:** Compare 2–5 candidates inside the same Search Ring side-by-side on Total Score, Category breakdown, and **3-Year Site Cost Delta (KES & USD)** so leadership can pick Candidate A vs. B in minutes.

4. **Investor Summary View (Read-Only Ready):**
   - Clean KPI cards (Active Search Rings, Scouted Lots, Green Finalists, Graveyard Saves, Pipeline Coverage Map) with landlord PII masked for `VIEWER` role.

5. **Verification & Handoff:**
   - Verify TypeScript build (`npm run build`), verify all pages against the running backend + Nairobi seed data, and update `docs/PROGRESS.md`.
```

---

## Phase 4 Prompt — Contracts, Kenya Permits (KPLC/EPRA/NEMA/County), Doc Vault & Inventory Handoff

> **Recommended Model:** `Gemini Helium (High)` *(or `Gemini Neon (Medium)`)*

```markdown
Read `docs/PROGRESS.md`, `docs/site-planner-requirements.md` (FR-6, FR-7, FR-8, FR-9.2), and `docs/site-planner-data-model.md` (Sections 3.5–3.6).

Implement **Phase 4 (TSS, Contracts/Leases, Permits, Document Vault & Operational Inventory Handoff)** across `backend/` and `frontend/`:

1. **Document Vault (`site_media` via `StorageBackend`):**
   - Backend authenticated upload/download streaming endpoints (`POST /api/v1/candidates/{id}/media`, `GET /api/v1/media/{id}`) backed by the pluggable `StorageBackend` (local disk volume in V1, S3/R2-compatible via env vars — avoids Tailscale presigned-URL CORS/hostname headaches), validating MIME types/sizes and tagging by `media_tag` (`TITLE_DOC`, `LEASE_PDF`, `PERMIT_PDF`, `TSS_DRAWING`, plus scout photo tags).
   - Reusable frontend Document Upload & Preview gallery inside the Candidate Workspace.

2. **Technical Site Survey (TSS) Module:**
   - Full CRUD API + UI tab for Engineers: KPLC transformer ID, 3-phase tie-in distance, headroom (kVA), soil type (incl. Black Cotton / Murram), planned bays/solar kWp/BESS kWh, **Pumzika Zone** ecosystem stall m² breakdown (café, repair, shower, restroom), and binding CapEx fields that automatically refresh the 3-Year Cost Delta.

3. **Contracts & Landlord KYC Module:**
   - Full CRUD API + UI tab for Legal/Acquisition: Landlord organization & KYC status, Ardhisasa title verification toggle/date, LOI → Conditional Lease → Active Lease lifecycle, monthly rent, rent-free grace period, escalation rules, and **prominent warning badges** if `has_permit_escape_clause`, `permits_subletting_ecosystem`, or `has_equipment_removal_right` are unchecked.

4. **Regulatory & Utility (DSO) Permits Checklist:**
   - Auto-provision a Kenya starter checklist button for any Stage 4A candidate: **KPLC Grid Interconnection**, **EPRA**, **NEMA**, **County Zoning/Building/SBP**, **Public Health (Café/Shower)**, and **Fire Safety (Lithium Charging)**.
   - Track status, authority ref #, quoted fee, expiry/due dates, blockers, and uploaded certificates.

5. **Stage 4B Ready-to-Build (NTP) & Inventory Handoff:**
   - Enforce gate validation: TSS Approved + Ardhisasa Verified + Lease Signed + all mandatory permits Approved.
   - `POST /api/v1/candidates/{id}/graduate-ntp`: Generates an immutable `inventory_handoff_snapshots` record with unique `inventory_site_id` (e.g., `VB-KE-NBO-002`), inserts the new building site into `operational_sites_mirror`, optionally moves sibling candidates in the same ring to `RESERVE_BACKUP`, and provides **Download JSON** + **Printable Handoff Summary PDF/View**.

6. **Verification & Handoff:**
   - Add pytest coverage for gate enforcement and immutable snapshot generation; verify end-to-end graduation flow in UI; update `docs/PROGRESS.md`.
```

---

## Phase 5 Prompt — Offline-First Mobile PWA (`/scout`), Voice AI Extraction & Auto-Enrichment

> **Recommended Model:** `Gemini Neon (High)`

```markdown
Read `docs/PROGRESS.md`, `docs/site-planner-requirements.md` (FR-3 & FR-9.3 #1), and `docs/site-planner-data-model.md` (`scout_submissions` & `site_media`).

Implement **Phase 5 (Guided Offline-First Mobile PWA `/scout`, Voice-to-Field AI Pipeline & GIS Auto-Enrichment)**:

1. **Installable Offline-First Mobile PWA (`frontend/src/pages/scout/...` via `vite-plugin-pwa`):**
   - Configure PWA `manifest.webmanifest`, icons, and Service Worker caching (`vite-plugin-pwa`) so scouts can install VoltBay Scout to Android/iOS home screens.
   - Use `IndexedDB` (via Dexie.js) to store draft submissions, compressed photos, and recorded audio offline, with an explicit Sync Queue screen showing `Saved Offline`, `Syncing`, `Synced`, and `Retry` states.
   - **Guided 4-Step Mobile Capture Flow (thumb-friendly, high contrast for outdoor sunlight):**
     - Step 1: **GPS Lock & Ring Picker** (displays live accuracy in meters, rejects/warns if >50 m accuracy, captures `captured_offline_at`).
     - Step 2: **5 Labeled Photo Slots** (`Street Access`, `Lot Interior`, `Sky View / Shading`, `Nearest Transformer Pole`, `Neighboring Buildings`) with client-side JPEG compression (~1600px max) while preserving captured GPS coordinates.
     - Step 3: **1-Tap Voice Note Recorder** (`MediaRecorder` up to 90s for English/Swahili notes) + optional quick fields (landlord name/phone, asking rent KES, rough m², quick knockout flags).
     - Step 4: **Review & Submit/Queue** (generates `client_local_id` UUID for idempotent retries).

2. **Backend Idempotent Submission Intake & Voice AI Extraction:**
   - `POST /api/v1/scout/submissions` (idempotent on `(submitted_by, client_local_id)`): stores submission, links uploaded `StorageBackend` media, and creates a `DRAFT_INTAKE` `site_candidate` (or attaches to existing).
   - **Voice-to-Field AI Service (Gemini API, with clean mock/stub fallback when `GEMINI_API_KEY` is unset):** Transcribes English/Swahili audio, extracts structured JSON (`landlord_name`, `landlord_phone`, `asking_rent_kes`, `estimated_sqm`, `observations`, `risk_flags`), stores in `scout_submissions.ai_extracted_payload`, and surfaces a 1-click **"Review & Apply AI Draft"** panel for Acquisition Managers.

3. **GIS Auto-Enrichment Background Service:**
   - Triggered automatically on new candidate coordinates (and re-runnable via button):
     - **PVGIS API** lookup for Nairobi/East Africa annual solar irradiance (`kWh/m²/yr`).
     - **OpenStreetMap Overpass API** query for nearby POIs within `500 m` (markets, fuel stations, transit stops, hospitals).
     - Internal PostGIS **nearest live/approved VoltBay site distance** and **50 m Graveyard proximity check**.
   - Gracefully degrades with timeouts and caches results in `site_candidates.auto_enrichment_json`.

4. **Verification & Handoff:**
   - Test offline queue & idempotent duplicate-submission handling, mock-test AI extraction + PVGIS/OSM parsers in `pytest`, verify mobile viewport UX, and update `docs/PROGRESS.md`.
```

---

## Phase 6 Prompt — AI Comparison Memo, Pipeline Chaser, Audit & Tailscale Deployment

> **Recommended Model:** `Gemini Helium (High)` for Parts 1–2, then switch to `Gemini Neon (Extra / xhigh)` for Part 3 (Security & Edge-Case Audit)

```markdown
Read `docs/PROGRESS.md` and `docs/site-planner-requirements.md` (FR-9.3 #2–3, Section 5).

Implement **Phase 6 (AI Decision Tools, Pipeline Chaser & Production/Tailscale Hardening)**:

1. **1-Page Executive Candidate Comparison Memo Generator:**
   - `POST /api/v1/search-rings/{id}/comparison-memo`: Feeds deterministic scores, category strengths/weaknesses, 3-Year Cost Delta (KES & USD), TSS/KPLC findings, and lease risks of the top 2–5 candidates into Gemini API (with deterministic template fallback if API key unset) to produce a crisp 1-page markdown/printable investment memo recommending Candidate A vs. B.
   - Add a "Generate Executive Memo" button + printable view in the Search Ring Comparator UI.

2. **Pipeline Chaser & Due-Diligence Alerts:**
   - Backend scanner job (`POST /api/v1/alerts/run-chaser` + CLI/cron runner) detecting:
     - Candidates stalled in the same stage `> 14 days`
     - Missing Ardhisasa title check or Landlord KYC in Stage 4A
     - KPLC quotes or permits expiring within `14 days`
     - Approved Search Rings in `SCOUTING` for `> 21 days` with `< 2` viable candidates
   - Persist alerts in an `alerts` table, surface them in an in-app Notification Center bell, and add optional SMTP email digest output.

3. **Deep Security, Data Integrity & Tailscale Production Hardening:**
   - Audit every endpoint for RBAC enforcement (`FIELD_SCOUT` isolation, `VIEWER` read-only + PII masking, `ADMIN`-only knockout waivers and NTP graduation).
   - Verify audit log coverage, file upload size/MIME validation, SQL/PostGIS injection safety, rate limiting on AI endpoints, and database backup script (`pg_dump`).
   - Add production `docker-compose.prod.yml`, Caddy/Tailscale Serve reverse-proxy configuration, and `docs/DEPLOYMENT_TAILSCALE.md` explaining step-by-step setup on a single VPS (e.g., Hetzner/DigitalOcean) with Tailscale private access.

4. **Final Verification:**
   - Run full backend `pytest` suite, frontend production build, and smoke-test the full lifecycle (Demand Lead → Search Ring → Mobile PWA Scout Submission → Knockouts → Scoring → TSS/Lease/Permits → NTP Graduation → Executive Memo).
   - Finalize `docs/PROGRESS.md`.
```

---

## Optional Parallel Prompt — Pilot #1 Vocational School Session & Unit Economics Logger

> **Recommended Model:** `Gemini Helium (High)` *(Run in a completely separate conversation & subdirectory `pilot-logger/` if launching the vocational school pilot before Site Planner is done)*

```markdown
Build a lightweight, standalone **Pilot #1 Session & Unit Economics Logger** in `pilot-logger/` (FastAPI + SQLite/Postgres + mobile-friendly Vite/React web UI, deployable behind Tailscale) for VoltBay's Nairobi vocational school pilot where stations provide the chargers and operations run semi-manually:

1. **Fast Attendant Check-In / Check-Out Screen (Tablet/Phone friendly):**
   - Check-in: Rider phone/name, bike & battery model, bay number, start time, starting SoC % (optional), initial meter kWh reading.
   - Check-out: End time, final meter kWh reading (auto-calculates kWh delivered & dwell minutes), M-Pesa transaction code & amount paid (KES), and quick checkboxes for mini-economy services used during wait time (`Café`, `Bike Repair`, `Shower`, `Phone Charge`).
2. **Daily Tenant & Expense Log:**
   - Log daily/weekly micro-tenant rent collected (Café, Mechanic, Shower), grid/KPLC meter readings, outage durations, and operating costs.
3. **Investor-Ready Unit Economics Dashboard:**
   - Live charts & CSV export showing: Sessions/day, Average dwell time by hour of day, kWh sold/day, Revenue per bay (KES & USD), M-Pesa reconciliation completeness, Energy margin (Revenue − KPLC cost), Mini-economy attach rate %, and Monthly station P&L.
```
