# VoltBay Site Planner — Implementation Progress

**Current Status:** Phase 6 Complete — All 6 Delivery Phases Implemented, Audited, Tested & Ready for Tailscale Single-VPS Deployment  
**Deployment Guide:** [DEPLOYMENT_TAILSCALE.md](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/docs/DEPLOYMENT_TAILSCALE.md)

---

## Architecture & Repository Layout

```text
SPARK/
├── docker-compose.yml              # Local dev PostgreSQL 16 + PostGIS (postgis/postgis:16-3.4) + media volume
├── docker-compose.prod.yml         # Hardened single-VPS prod stack (Postgres + FastAPI + loopback Caddy)
├── deploy/caddy/                   # Production Caddyfile + multi-stage SPA/PWA + Caddy Dockerfile
├── scripts/                        # backup_postgres.sh (pg_dump + SHA-256 + verify) & restore_postgres.sh
├── Makefile                        # Dev/ops shortcuts: up, down, migrate, seed, test, test-e2e, run-chaser, backup
├── .env.example                    # Local dev environment template (copy to .env)
├── .env.prod.example               # Production Tailscale VPS environment template (copy to .env.prod)
├── docs/
│   ├── site-planner-requirements.md
│   ├── site-planner-data-model.md
│   ├── implementation-prompts.md
│   ├── DEPLOYMENT_TAILSCALE.md     # Step-by-step single-VPS + Tailscale Serve deployment guide
│   └── PROGRESS.md                 # This file
├── backend/                        # Python 3.12 + FastAPI + SQLAlchemy 2.0 + GeoAlchemy2 + Alembic
│   ├── Dockerfile                  # Non-root multi-stage production image
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── alembic/versions/           # 0001_initial_site_planner + 0002_add_alerts_table
│   ├── app/
│   │   ├── config.py               # Pydantic settings (DATABASE_URL, AUTH_MODE, rate limits, SMTP, storage)
│   │   ├── db.py                   # Async SQLAlchemy engine + site_planner schema Base
│   │   ├── storage.py              # Pluggable StorageBackend (LocalStorageBackend + S3StorageBackend)
│   │   ├── auth.py                 # Tailscale header + JWT auth + RBAC role guards
│   │   ├── main.py                 # FastAPI app + CORS + security headers middleware + config guard
│   │   ├── seed.py                 # Idempotent Nairobi demo & v1.0-kenya rubric seed script
│   │   ├── cli/                    # run_chaser.py standalone CLI / cron runner
│   │   ├── models/                 # enums.py + site_planner.py (19 tables incl. alerts + GIST indexes)
│   │   ├── schemas/                # auth.py + domain.py + phase4.py + phase5.py + phase6.py
│   │   ├── services/               # audit, spatial, scoring, stage_gate, handoff, voice_ai, enrichment,
│   │   │                           # comparison_memo, chaser, security, rate_limit
│   │   └── routers/                # health, auth, organizations, demand_leads, search_rings,
│   │                               # candidates, rubrics, map_geojson, audit_logs,
│   │                               # media, tss, contracts, permits, handoff, scout, alerts
│   └── tests/                      # pytest-asyncio integration, unit, security & lifecycle tests (33 passing)
└── frontend/                       # Vite + React 19 + TypeScript + Tailwind CSS v4 + MapLibre GL JS + vite-plugin-pwa + Dexie
    ├── package.json
    ├── vite.config.ts              # VitePWA manifest.webmanifest + Workbox SW caching
    ├── public/icons/               # PWA icons (192px, 512px, apple-touch-icon, SVG)
    └── src/
        ├── App.tsx                 # Role-aware router + /scout offline PWA + /handoff-print view
        ├── types/api.ts            # Typed OpenAPI domain & GeoJSON interfaces
        ├── lib/                    # api.ts, domain.ts (geodesic math, scoring preview, PII masking), permissions.ts
        ├── context/AuthContext.tsx # jwt_dev / tailscale auth + offline session cache + dev role switcher
        ├── components/             # layout/, common/, map/ (GisMap, Inspector, CreateDrawer), workspace/ (StageStepper, KnockoutsTab, RubricTab, RingComparator, TssTab, ContractsTab, PermitsTab, DocumentVaultTab, HandoffTab, ScoutAiDraftPanel, OverviewTab)
        └── pages/                  # MapViewPage, SearchRingsPage, RingComparePage, CandidatesPage, CandidateDetailPage, HandoffPrintPage, GraveyardPage, InvestorSummaryPage, scout/ (ScoutPwaPage, Step1–Step4, SyncQueueView, db.ts, imageCompression.ts, syncEngine.ts)
```

---

## How to Run Locally

```bash
# 1. Start PostgreSQL 16 + PostGIS
docker compose up -d

# 2. Apply migrations and seed Nairobi demo data (idempotent)
cd backend
uv sync --python /usr/local/bin/python3.12 --extra dev
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed

# 3. Run backend tests & API server
.venv/bin/pytest -v
.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# 4. Run frontend dev server (separate terminal)
cd frontend
npm install
npm run dev
```

---

## Key Environment Variables (`.env.example`)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | `postgresql+asyncpg://spark:...@localhost:5432/spark_site_planner` | Async PostGIS connection string |
| `AUTH_MODE` | `jwt_dev` | `jwt_dev` (Bearer JWT + dev login) or `tailscale` (`Tailscale-User-Login` header + JWT fallback for `/scout`) |
| `JWT_SECRET` | dev secret | HMAC signing key for JWTs (replace in production) |
| `STORAGE_BACKEND` | `local` | `local` (single-VPS volume) or `s3` (Cloudflare R2 / AWS S3) |
| `MEDIA_LOCAL_ROOT` | `../data/media` | Root directory for local object storage |
| `GEMINI_API_KEY` | *(empty — stub fallback)* | Gemini API key for Swahili/English audio transcription & structured extraction |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID used by the Voice-to-Field extraction service |
| `ENRICHMENT_TIMEOUT_SECONDS` | `6.0` | HTTP timeout for PVGIS and OSM Overpass auto-enrichment lookups |
| `CHASER_STALLED_DAYS` | `14` | Pipeline Chaser threshold for candidates stalled in the same stage |
| `CHASER_PERMIT_EXPIRY_DAYS` | `14` | Pipeline Chaser lookahead window for expiring KPLC quotes & permits |
| `CHASER_RING_SCOUTING_DAYS` | `21` | Pipeline Chaser threshold for Search Rings stuck in `SCOUTING` |
| `CHASER_MIN_VIABLE_CANDIDATES` | `2` | Minimum viable candidates required in an active `SCOUTING` ring |
| `SMTP_HOST` / `SMTP_PORT` / `ALERT_DIGEST_RECIPIENTS` | *(empty — skip send)* | Optional SMTP server & comma-separated recipients for email digest |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Backend base URL for Vite frontend |

---

## Seeded Dev Accounts (`jwt_dev` password: `voltbay-dev-pass`)

| Email | Role | Person |
| :--- | :--- | :--- |
| `admin@voltbay.ke` | `ADMIN` | Wanjiku Mwangi |
| `acq@voltbay.ke` | `ACQUISITION_MGR` | Brian Otieno |
| `scout@voltbay.ke` | `FIELD_SCOUT` | Peter Kamau |
| `engineer@voltbay.ke` | `ENGINEER` | Faith Chebet |
| `legal@voltbay.ke` | `LEGAL` | David Njoroge |
| `investor@voltbay.ke` | `VIEWER` | Elena Lindqvist |

---

## Phase 1 Completed Checklist

- [x] Initialized monorepo (`backend/`, `frontend/`, `docker-compose.yml`, `Makefile`, `.gitignore`, `.env.example`).
- [x] Implemented all 18 `site_planner` tables, PostgreSQL ENUMs, GIST spatial indexes, CHECK constraints, and unique constraints (including `(submitted_by, client_local_id)` on `scout_submissions` for offline PWA idempotency).
- [x] Applied Alembic migration `0001_initial_site_planner` cleanly against PostgreSQL 16 + PostGIS.
- [x] Implemented pluggable `StorageBackend` (`LocalStorageBackend` with path-traversal protection + `S3StorageBackend` for R2/S3).
- [x] Implemented dual-mode auth (`AUTH_MODE=jwt_dev` and `AUTH_MODE=tailscale`) + RBAC guards (`ADMIN_ONLY`, `PIPELINE_WRITERS`, `SCOUT_SUBMITTERS`, `ENGINEER_WRITERS`, `LEGAL_WRITERS`, `ALL_AUTHENTICATED`).
- [x] Implemented `GET /api/health` (live `PostGIS_Version()` + storage check), `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/dev-users`, and `GET /api/auth/users` (Admin-only).
- [x] Seeded idempotent Nairobi demo dataset: `v1.0-kenya` rubric (14 criteria summing strictly to `100.00`), 6 users, 5 organizations, Pilot #1 (`VB-KE-NBO-001`), 3 demand leads, 2 search rings, 4 candidates (`KE-NBO-R001-A` Green 88.80 with TSS/lease/6 permits, `B` Amber backup, `C` Mobile PWA Draft, `D` Graveyard lot).
- [x] Verified Vite + React + TypeScript + Tailwind v4 frontend production build (`npm run build`).
- [x] Verified `pytest` suite and `ruff check`.

---

## Phase 2 Completed Checklist & API Reference

- [x] Implemented CRUD + spatial APIs for `organizations`, `demand_leads`, `search_rings` (including lead linking & Admin approval), and `site_candidates`.
- [x] Implemented `GET /api/v1/map/geojson` single optimized PostGIS `FeatureCollection` with query filters for layer visibility (`demand_leads`, `search_rings`, `active_candidates`, `graveyard_lots`, `operational_sites`).
- [x] Implemented automatic PostGIS **50 m Graveyard proximity warnings** on candidate creation and pin moves (`POST`/`PATCH /api/v1/candidates`), plus **Search Ring cannibalization checks** against `BUILDING`/`LIVE` `operational_sites_mirror` rows and active `APPROVED` Search Rings using `min_buffer_meters`.
- [x] Implemented Stage 0 **7 Hard Knockouts** (`GET/PUT /api/v1/candidates/{id}/knockouts`), failing knockout stage-gate blocking, Admin-only `WAIVED_BY_ADMIN` with mandatory rationale, and `POST /api/v1/candidates/{id}/reject` + `/reopen` preserving full rejection history.
- [x] Implemented versioned **100-Point Scoring Engine** (`GET /api/v1/rubrics/active`, `GET/PUT /api/v1/candidates/{id}/scores`) with deterministic `provisional_score`, `score_completeness_pct`, `final_score` (only at 100%), and `decision_tier` (`GREEN >= 80`, `AMBER 65–79.99`, `RED < 65`).
- [x] Implemented server-side **3-Year Site Cost Delta** calculator in KES + USD (civil, grid tie-in, solar/BESS deltas + 36 months of rent accounting for lease `rent_free_grace_months` and compound `escalation_pct`/`escalation_interval_months`, falling back to `36 × asking_rent_monthly`).
- [x] Implemented full **Stage-Gate State Machine** (`POST /api/v1/candidates/{id}/transition`) enforcing exit gates for `DRAFT_INTAKE → KNOCKOUT_REVIEW → SCORING_FIRST_VISIT → SHORTLISTED → LOI_SIGNED → SITE_LOCKED_4A → RTB_NTP_4B → GRADUATED_TO_INVENTORY` and immutable `activity_audit_log` writes (`GET /api/v1/audit-logs`).
- [x] Verified full test suite (`14 passed in 6.04s`, 0 warnings) and `ruff check app tests` (`All checks passed!`).

### Phase 2 Backend Endpoints (`/api/v1/...`)

| Endpoint | Method(s) | Auth / Role Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/organizations` | `GET`, `POST` | Read: All / Write: Admin, Acq Mgr, Legal | List/filter & create landlords, host partners, associations |
| `/api/v1/organizations/{id}` | `GET`, `PATCH` | Read: All / Write: Admin, Acq Mgr, Legal | Retrieve & update organization / KYC status |
| `/api/v1/demand-leads` | `GET`, `POST` | Read: All / Create: Admin, Acq Mgr, Scout | List/filter & log geospatial demand signals (Point/Polygon) |
| `/api/v1/demand-leads/{id}` | `GET`, `PATCH` | Read: All / Update: Admin, Acq Mgr | Retrieve & update demand lead |
| `/api/v1/search-rings` | `GET`, `POST` | Read: All / Write: Admin, Acq Mgr | List & create Search Rings with PostGIS cannibalization check + lead linking |
| `/api/v1/search-rings/{id}` | `GET`, `PATCH` | Read: All / Update: Admin, Acq Mgr (Approve: Admin) | Retrieve/update ring, re-run cannibalization check |
| `/api/v1/search-rings/{id}/approve` | `POST` | Admin only | Approve Search Ring & log `RING_APPROVED` |
| `/api/v1/search-rings/{id}/leads` | `POST` | Admin, Acq Mgr | Link demand leads to Search Ring |
| `/api/v1/search-rings/{id}/leads/{lead_id}` | `DELETE` | Admin, Acq Mgr | Unlink demand lead from Search Ring |
| `/api/v1/search-rings/{id}/cannibalization-check` | `GET` | All authenticated | On-demand PostGIS cannibalization check |
| `/api/v1/map/geojson` | `GET` | All authenticated | Optimized multi-layer GeoJSON `FeatureCollection` |
| `/api/v1/rubrics/active` | `GET` | All authenticated | Active scoring rubric (`v1.0-kenya`) + 14 criteria & anchors |
| `/api/v1/candidates` | `GET`, `POST` | Read: All / Create: Admin, Acq Mgr, Scout | List & create candidate (50 m Graveyard check + 7 knockouts + 3-yr cost delta) |
| `/api/v1/candidates/{id}` | `GET`, `PATCH` | Read: All / Update: Admin, Acq Mgr | Retrieve/update candidate (re-runs 50 m Graveyard check on pin move + cost delta) |
| `/api/v1/candidates/{id}/knockouts` | `GET`, `PUT` | Read: All / Write: Admin, Acq, Eng, Legal (`WAIVED_BY_ADMIN`: Admin) | Read & batch-update all 7 Stage 0 hard knockouts |
| `/api/v1/candidates/{id}/knockouts/{rule_code}` | `PUT` | Admin, Acq, Eng, Legal (`WAIVED_BY_ADMIN`: Admin) | Update single knockout rule |
| `/api/v1/candidates/{id}/reject` | `POST` | Admin, Acq Mgr | Move to `REJECTED_GRAVEYARD` with mandatory reason codes + notes |
| `/api/v1/candidates/{id}/reopen` | `POST` | Admin, Acq Mgr | Reopen Graveyard lot (optionally into new Ring) preserving rejection history |
| `/api/v1/candidates/{id}/scores` | `GET`, `PUT` | Read: All / Write: Admin, Acq, Eng, Legal | Read & batch-upsert 1–5 scores with deterministic provisional/final/tier math |
| `/api/v1/candidates/{id}/cost-delta` | `GET` | All authenticated | Compute 3-Year Cost Delta breakdown (KES + USD) |
| `/api/v1/candidates/{id}/cost-delta/recalculate` | `POST` | Admin, Acq Mgr | Recalculate & persist 3-Year Cost Delta |
| `/api/v1/candidates/{id}/transition` | `POST` | Stage-specific RBAC (NTP/Grad: Admin) | Execute audited stage-gate transition with exit-gate validation |
| `/api/v1/audit-logs` | `GET` | All authenticated | Query immutable `activity_audit_log` entries |


---

## Phase 3 Completed Checklist

- [x] Built high-contrast operational desktop app shell (`frontend/src/components/layout/AppShell.tsx` + `LoginScreen.tsx`) with top/responsive navigation across **Map View** (`/`), **Search Rings** (`/rings`), **Candidates Pipeline** (`/candidates`), **Graveyard** (`/graveyard`), **Investor Summary** (`/investor`), and **Ring Comparator** (`/rings/:ringId/compare`), preserving `/scout` PWA placeholder.
- [x] Implemented `AuthContext` with `AUTH_MODE=jwt_dev` login screen + instant one-click **Dev Role Switcher** (using `/api/auth/dev-users` & `/api/auth/login`), automatic mutation-control hiding and Landlord PII masking for `VIEWER` role (`frontend/src/lib/permissions.ts`).
- [x] Implemented interactive **MapLibre GL JS** GIS map (`frontend/src/components/map/GisMap.tsx` + `MapViewPage.tsx`) centered on Nairobi with instant **OSM / Satellite** basemap toggle and toggleable layers: Operational Stations (`LIVE`/`BUILDING`), Demand Leads (bike counts & daily riders), true-scale geodesic **Search Rings** color-coded by status, **Candidate Pins** colored by Decision Tier (`Green`/`Amber`/`Red`/`Unscored`), and **Rejected / Graveyard** skull pins with hover tooltips displaying rejection reasons & date.
- [x] Implemented right-hand slide-over **Map Inspector Drawer** (`MapInspectorDrawer.tsx`) with PostGIS cannibalization & 50 m Graveyard warnings, Admin Ring approval, and **Drop New Pin / Create Ring** mode (`MapCreateDrawer.tsx`) with live client-side + PostGIS server-verified cannibalization and 50 m Graveyard proximity banners.
- [x] Built **Candidate Detail Workspace** (`CandidateDetailPage.tsx`) featuring the 8-stage stepper (`Draft → Knockouts → Scoring → Shortlisted → LOI → 4A Lock → 4B RTB → Inventory`) with server-gated transitions, Provisional/Final Score badge, completeness progress bar, and Decision Tier pill:
  - **Knockouts Tab (`KnockoutsTab.tsx`):** 7-rule interactive Pass/Fail/Pending (+ Admin-only `WAIVED_BY_ADMIN`) checklist with mandatory evidence notes validation and one-click "Move to Graveyard" modal (`RejectModal.tsx`).
  - **100-Point Rubric Tab (`RubricTab.tsx`):** Grouped by Categories A–E with exact weights, `1 / 3 / 5` anchor guidance tooltips/cards, `1–5` selector buttons, evidence notes, and instant live recalculated score preview.
  - **Search Ring Side-by-Side Comparator (`RingComparator.tsx` / `RingComparePage.tsx`):** Compares 2–5 candidates inside the same Search Ring on Total Score, Category A–E breakdown, expandable 14-criterion matrix, and **3-Year Site Cost Delta (KES & USD)** with baseline cost-delta comparison.
  - **Overview & Economics Tab (`OverviewTab.tsx`):** Editable site rent/CapEx inputs triggering server 3-Year Cost Delta recalculation, auto-enrichment display, PII-masked Landlord profile, and immutable audit log trail.
- [x] Built **Graveyard Page** (`GraveyardPage.tsx`) with reason-code filters and **Reopen Lot** modal (`ReopenModal.tsx`), and **Investor Summary Page** (`InvestorSummaryPage.tsx`) with KPI cards, embedded Pipeline Coverage Map, tier mix chart, and PII-masked finalists table.
- [x] Verified clean TypeScript + Vite production build (`npm run build` → 0 errors) and added headless **Playwright E2E test suite** (`frontend/playwright.config.ts`, `frontend/e2e/phase3.spec.ts`, `npm run test:e2e` / `make test-e2e`) verifying all Phase 3 screens, MapLibre GIS layers, Search Ring Comparator, 7-rule Knockouts, 100-Point Rubric live score preview, Graveyard, Investor Summary, and `VIEWER` RBAC/PII masking against the live FastAPI + PostGIS backend (`2 passed in 19.3s`, 0 console/API errors).

---

## Phase 4 Completed Checklist & API Reference

- [x] **Document Vault (`site_media` via `StorageBackend`):** Implemented authenticated streaming upload/list/download/delete endpoints (`POST/GET /api/v1/candidates/{id}/media`, `GET/DELETE /api/v1/media/{id}`) with MIME allowlist (`JPEG`, `PNG`, `WebP`, `HEIC`, `PDF`, `DXF`, `DWG`, audio, text), 25 MB size limit, filename sanitization, and `media_tag` filtering (`TITLE_DOC`, `LEASE_PDF`, `PERMIT_PDF`, `TSS_DRAWING`, plus scout photo tags). Built reusable frontend `DocumentVaultTab.tsx` using Bearer-authenticated blob fetches for zero presigned-URL CORS/Tailscale issues.
- [x] **Technical Site Survey (TSS) Module:** Full CRUD API (`/api/v1/candidates/{id}/tss`) + `TssTab.tsx` for Engineers/Admins covering KPLC transformer ID, 3-phase tie-in distance, headroom (kVA), soil type (with Black Cotton soil warning banner), drainage plan, planned bays/solar kWp/BESS kWh, **Pumzika Zone** ecosystem stall m² breakdown (`cafe`, `repair`, `shower`, `restroom`), and binding CapEx fields that automatically sync and refresh the server-side **3-Year Cost Delta**.
- [x] **Contracts & Landlord KYC Module:** Full CRUD API (`/api/v1/candidates/{id}/contracts`) + `ContractsTab.tsx` for Legal/Acquisition/Admins covering Landlord org & KYC status updates, Ardhisasa title verification toggle/date, `LOI → Conditional Lease → Active Lease` lifecycle, monthly rent, rent-free grace period, escalation rules (auto-refreshing 3-Year Cost Delta), linked vault documents, and **prominent warning badges** (server-computed `clause_warnings` + UI alert pills) when `has_permit_escape_clause`, `permits_subletting_ecosystem`, or `has_equipment_removal_right` are unchecked.
- [x] **Regulatory & Utility (DSO) Permits Checklist:** Full CRUD API (`/api/v1/candidates/{id}/permits`) + idempotent `POST .../provision-kenya-checklist` endpoint provisioning the 8 Kenya starter tracks (**KPLC Grid Interconnection**, **EPRA**, **NEMA**, **County Zoning/Change of User**, **County Building/Canopy**, **County SBP**, **Public Health Café/Shower**, **Fire Safety Lithium Charging**) + `PermitsTab.tsx` tracking status, ref #, quoted fee, due/expiry date, blockers, and certificate vault attachments.
- [x] **Stage 4B Ready-to-Build (NTP) & Immutable Inventory Handoff:** Single-source-of-truth gate evaluator (`app/services/handoff.py`), `GET .../handoff-readiness`, `POST .../graduate-ntp` (Admin-only, enforces Knockouts + 100% Rubric Score + TSS Approved + Ardhisasa Verified + Lease Signed + all mandatory permits Approved), immutable `inventory_handoff_snapshots` with SHA-256 `integrity_sha256` and auto-sequenced `inventory_site_id` (e.g., `VB-KE-NBO-002`), `operational_sites_mirror` insert (`BUILDING`), optional sibling move to `RESERVE_BACKUP`, ring transition to `FULFILLED`, **Download JSON** (`GET .../handoff-snapshot/json`), and **Printable Handoff Summary PDF/View** (`HandoffPrintPage.tsx` at `/candidates/:candidateId/handoff-print`).
- [x] Fixed `OverviewTab.tsx` rent-source label check to match backend `LEASE_CONTRACT`.
- [x] Verified `ruff check app tests` (`All checks passed!`), `pytest -v` (**18 passed in 9.80s**, covering all Phase 1–4 API, RBAC, cost-delta, gate enforcement & immutability tests), `npm run build` (0 TypeScript errors), and Playwright E2E (`frontend/e2e/phase3.spec.ts` + `frontend/e2e/phase4.spec.ts` → **3 passed in 25.0s**, 0 console/API errors).

### Phase 4 Backend Endpoints (`/api/v1/...`)

| Endpoint | Method(s) | Auth / Role Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/candidates/{id}/media` | `GET`, `POST` | Read: All / Upload: Non-Viewer | List & upload tagged files via `StorageBackend` (25 MB max, MIME validated) |
| `/api/v1/media/{id}` | `GET`, `DELETE` | Read: All / Delete: Admin, Acq, Eng, Legal | Authenticated streaming download/inline view & safe delete |
| `/api/v1/candidates/{id}/tss` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | Read: All / Write: Admin, Engineer | Full TSS CRUD; auto-syncs binding civil/grid CapEx → 3-Yr Cost Delta |
| `/api/v1/candidates/{id}/contracts` | `GET`, `POST` | Read: All / Write: Admin, Legal, Acq Mgr | List & create LOI/Conditional/Full leases with clause warnings & cost refresh |
| `/api/v1/candidates/{id}/contracts/{cid}` | `PATCH`, `DELETE` | Admin, Legal, Acq Mgr | Update/delete lease terms, Ardhisasa verification & clauses |
| `/api/v1/candidates/{id}/permits` | `GET`, `POST` | Read: All / Write: Admin, Legal, Acq, Eng | List & create regulatory/DSO permit tasks |
| `/api/v1/candidates/{id}/permits/{pid}` | `PATCH`, `DELETE` | Admin, Legal, Acq, Eng | Update status/ref/fee/blocker/certificate or delete permit |
| `/api/v1/candidates/{id}/permits/provision-kenya-checklist` | `POST` | Admin, Legal, Acq, Eng | Idempotently provision 8 Kenya starter permit tracks |
| `/api/v1/candidates/{id}/handoff-readiness` | `GET` | All authenticated | Live Stage 4B NTP gate checklist + suggested `inventory_site_id` + siblings |
| `/api/v1/candidates/{id}/graduate-ntp` | `POST` | Admin only | Enforce gates, emit immutable snapshot, insert mirror row, move siblings |
| `/api/v1/candidates/{id}/handoff-snapshot` | `GET` | All authenticated | Fetch immutable `inventory_handoff_snapshots` record |
| `/api/v1/candidates/{id}/handoff-snapshot/json` | `GET` | All authenticated | Download snapshot payload JSON attachment |

---

## Phase 5 Completed Checklist & API Reference

- [x] **Installable Offline-First Mobile PWA (`/scout` via `vite-plugin-pwa`):** Configured `manifest.webmanifest` (`VoltBay Site Planner` / `VoltBay Scout`, `start_url: /scout`, `display: standalone`), generated branded VoltBay PNG home-screen & favicon icons (`frontend/public/icons/`), registered Workbox Service Worker caching (`dist/sw.js` + NetworkFirst `/api/v1/search-rings` + CacheFirst OSM tiles), added `beforeinstallprompt` install button, and made `AuthContext` offline-resilient using cached authenticated sessions.
- [x] **IndexedDB Offline Persistence & Sync Queue (`Dexie.js`):** Built `frontend/src/pages/scout/db.ts` and `syncEngine.ts` storing draft submissions, client-compressed photos, recorded audio blobs, and offline-cached Search Rings in `IndexedDB` with an explicit **Sync Queue** screen displaying `Saved Offline`, `Syncing`, `Synced`, and `Retry` states, in-flight deduplication, automatic online-event sync, and per-item manual retry.
- [x] **Guided 4-Step Outdoor-Legible Mobile Capture Flow (`frontend/src/pages/scout/`):**
  - **Step 1 (`Step1GpsRing.tsx`):** High-accuracy GPS lock showing live accuracy in meters, rejecting/warning when accuracy `> 50 m` (with optional low-signal override flag), capturing `captured_offline_at`, and sorting offline-cached Search Rings by Haversine distance.
  - **Step 2 (`Step2Photos.tsx` + `imageCompression.ts`):** 5 labeled photo slots (`Street Access`, `Lot Interior`, `Sky View / Shading`, `Nearest Transformer Pole`, `Neighboring Buildings`) with client-side Canvas JPEG compression (`~1600px` max edge) preserving captured GPS coordinates.
  - **Step 3 (`Step3VoiceNotes.tsx`):** 1-tap `MediaRecorder` voice memo up to `90 s` (English/Swahili) with playback & audio-file fallback, plus optional quick structured fields (landlord name/phone, asking rent KES, rough m², typed notes, and quick knockout red-flag toggles).
  - **Step 4 (`Step4Review.tsx`):** Generates `client_local_id` UUID for idempotent retries, previews missing slots/flags, and supports **Submit & Sync Now** or **Save to Offline Queue**.
- [x] **Backend Idempotent Submission Intake & Voice-to-Field AI (`app/routers/scout.py`, `app/services/voice_ai.py`):**
  - `POST /api/v1/scout/submissions`: Concurrency-safe (PostgreSQL `pg_advisory_xact_lock`) and strictly idempotent on `(submitted_by, client_local_id)`; accepts multipart photos + voice note (stored via `StorageBackend` and linked in `site_media`) or JSON, creates a `DRAFT_INTAKE` `site_candidate` (or attaches to existing), and flags missing photo slots / low GPS accuracy.
  - Gemini REST API audio transcription & structured JSON extraction (`landlord_name`, `landlord_phone`, `asking_rent_kes`, `estimated_sqm`, `observations`, `risk_flags`) with a clean deterministic English/Swahili regex fallback when `GEMINI_API_KEY` is unset or unavailable.
  - Surfaced a 1-click **"Review & Apply AI Draft"** panel (`ScoutAiDraftPanel.tsx`) and pending-draft banner in `CandidateDetailPage.tsx` with authenticated voice playback, landlord organization creation/linking, optional knockout flagging, and 3-Year Cost Delta recalculation.
- [x] **GIS Auto-Enrichment Background Service (`app/services/enrichment.py`):** Automatically triggered via FastAPI `BackgroundTasks` on new candidates and pin moves, and re-runnable on demand via `POST /api/v1/candidates/{id}/enrich` + the **"Re-run GIS Enrichment"** button in `OverviewTab.tsx`. Combines **PVGIS** solar irradiance (`kWh/m²/yr`, optimal tilt, kWh/kWp), **OpenStreetMap Overpass** 500 m POIs (markets, fuel stations, transit stops, hospitals), and internal **PostGIS** nearest live/approved VoltBay site distances + 50 m Graveyard proximity check, caching results in `site_candidates.auto_enrichment_json` with graceful degradation on upstream timeouts.
- [x] **Verification:** `ruff check app tests` (`All checks passed!`), `pytest -v` (**23 passed**, including Voice AI Gemini mock & Swahili/English fallback, PVGIS/Overpass parsers, multipart idempotent duplicate-submission handling, AI draft apply, and enrichment degradation), `npm run build` (0 TypeScript errors + `dist/manifest.webmanifest` & `dist/sw.js` generated), and Playwright E2E (`phase3.spec.ts`, `phase4.spec.ts`, and mobile-viewport offline PWA `phase5.spec.ts` → **4 passed in 31.5s**).

### Phase 5 Backend Endpoints (`/api/v1/...`)

| Endpoint | Method(s) | Auth / Role Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/scout/submissions` | `POST` | Admin, Acq Mgr, Field Scout | Idempotent `(submitted_by, client_local_id)` multipart/JSON intake + media storage + Voice AI + background GIS enrichment |
| `/api/v1/scout/submissions` | `GET` | All authenticated (`FIELD_SCOUT` sees own only) | List scout submissions filtered by candidate or review status |
| `/api/v1/candidates/{id}/submissions` | `GET` | All authenticated (`FIELD_SCOUT` sees own only) | List scout submissions, voice media IDs & AI payloads for a candidate |
| `/api/v1/scout/submissions/{id}/reprocess-ai` | `POST` | Admin, Acq Mgr | Re-run Voice-to-Field AI extraction on stored audio/transcript |
| `/api/v1/scout/submissions/{id}/apply-ai-draft` | `POST` | Admin, Acq Mgr | 1-click apply of reviewed AI draft fields to Candidate, Landlord org, Knockouts & Cost Delta |
| `/api/v1/scout/submissions/{id}/status` | `PATCH` | Admin, Acq Mgr | Update submission `review_status` (`RAW`, `NEEDS_FOLLOWUP`, `VERIFIED`, `DISCARDED`) |
| `/api/v1/candidates/{id}/enrich` | `POST` | Admin, Acq Mgr, Engineer, Field Scout | On-demand PVGIS + OSM Overpass (500 m) + PostGIS spatial enrichment |

---

## Phase 6 Completed Checklist & API Reference

- [x] **1-Page Executive Candidate Comparison Memo Generator (`app/services/comparison_memo.py`):**
  - `POST /api/v1/search-rings/{id}/comparison-memo` compares 2–5 candidates inside a Search Ring using deterministic scores, Category A–E breakdown, top strengths/weaknesses, 3-Year Cost Delta (KES & USD + vs. lowest), TSS/KPLC findings (transformer ID, headroom, 3-phase distance, soil/Black Cotton warnings, quote/expiry), and lease/title/KYC risks (incl. clause warnings & knockout waivers).
  - Calls Gemini REST API when `GEMINI_API_KEY` is configured and falls back cleanly to a deterministic 1-page Markdown template when unset or unavailable (`provider: "gemini"` vs `"template_fallback"`).
  - Automatically redacts Landlord PII (`pii_masked: true`) for `VIEWER` role, blocks `FIELD_SCOUT` (`403`), enforces AI rate limiting (`429`), and records immutable `COMPARISON_MEMO_GENERATED` audit log entries.
  - Added **"Generate Executive Memo"** button + crisp white-paper printable modal (`ExecutiveMemoModal.tsx`) in `RingComparator.tsx` with pure-React safe Markdown rendering, head-to-head KPI strip, Copy MD, Download `.md`, Regenerate, and isolated `@media print` PDF export.
- [x] **Pipeline Chaser & Due-Diligence Alerts (`site_planner.alerts`, `app/services/chaser.py`, `app/routers/alerts.py`, `app/cli/run_chaser.py`):**
  - Added Alembic migration `0002_add_alerts_table` with `alert_severity`, `alert_type`, `alert_status` PostgreSQL enums and `site_planner.alerts` table (unique `dedup_key`, indexes on status/severity & entity).
  - Detects all 4 rules deterministically:
    1. Candidates stalled in the same stage `> 14 days` (via `activity_audit_log` stage events, fallback `updated_at`)
    2. Missing Ardhisasa title check or Landlord KYC in Stage 4A (`SITE_LOCKED_4A` / `RTB_NTP_4B`)
    3. KPLC quotes or permits expiring within `14 days` (incl. already expired)
    4. Approved Search Rings in `SCOUTING` for `> 21 days` with `< 2` viable candidates
  - Deduplicates/updates open alerts by `dedup_key`, re-opens if cleared condition recurs, auto-resolves alerts once underlying issues are fixed, and supports optional SMTP email digest (`send_email`, graceful `skipped_unconfigured` fallback + digest preview).
  - Added standalone CLI/cron runner (`python -m app.cli.run_chaser [--send-email] [--dry-run] [--json]` / `make run-chaser`).
  - Added in-app **Notification Center bell** (`NotificationCenter.tsx`) in `AppShell.tsx` header with live open/critical badge, `Active` / `Open Only` / `Resolved` filters, entity deep-links, **Ack** / **Resolve** actions, and Admin/Acq Mgr **Run Chaser** + SMTP digest toggle.
- [x] **Deep Security, Data Integrity & Tailscale Production Hardening (`app/services/security.py`, `app/services/rate_limit.py`):**
  - **RBAC & `FIELD_SCOUT` Isolation:** Scoped `FIELD_SCOUT` queries across candidates, knockouts, scores, cost delta, TSS, permits, media, submissions, map GeoJSON `active_candidates`, and alerts strictly to own scouted candidates / assigned Search Rings; blocked `FIELD_SCOUT` (`403`) from landlord organizations, leases/contracts, handoff readiness/snapshots, global audit logs, and executive memos; made `CandidateDetailPage.tsx` role-aware so scouts cleanly view their own candidates.
  - **Server-Side `VIEWER` PII Masking:** Enforced server-side redaction across organizations (`Masked (Investor View)`, null contacts/KRA PIN), candidates (`parcel_lr_number`), contracts (`landlord_org_name`), handoff snapshots & JSON downloads, scout submissions (AI payload & phone numbers), comparison memos, and audit logs (excluding `organization`/`auth` rows & scrubbing PII keys).
  - **Immutability & `ADMIN`-Only Controls:** Verified `ADMIN`-only knockout waivers (with mandatory non-empty rationale) and Stage 4B NTP graduation; extended `GRADUATED_TO_INVENTORY` immutability guard (`409`) to block post-NTP edits across candidates, knockouts, scores, TSS, contracts, permits, and media uploads; added missing audit entries (`AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `RING_FULFILLED`, and auto-created landlord `ORGANIZATION_CREATED`).
  - **Upload, Injection & Rate-Limit Hardening:** Added dangerous-extension blocking and binary magic-byte inspection (`validate_file_magic_bytes`) on vault & scout uploads, per-submission photo count (max 10) & total payload caps (50 MB), sandboxed `Content-Security-Policy` on media downloads, SQL `ILIKE` wildcard escaping, strict finite WGS84 & polygon vertex caps, sliding-window rate limiting (`429` + `Retry-After`) on Gemini memo/voice/reprocess, GIS enrichment, and login, malformed Tailscale header rejection, security response headers middleware, and fail-fast `REQUIRE_SECURE_CONFIG` secret validation.
  - **Backups & Tailscale Production Stack:** Added `scripts/backup_postgres.sh` (`pg_dump --format=custom`, SHA-256 checksum, `--verify` via `pg_restore --list`, optional `--include-media`, retention pruning), `scripts/restore_postgres.sh`, non-root `backend/Dockerfile`, multi-stage `deploy/caddy/Dockerfile` + `deploy/caddy/Caddyfile`, hardened `docker-compose.prod.yml` (internal-only Postgres/Backend, loopback-only `127.0.0.1:8080` Caddy for Tailscale Serve), `.env.prod.example`, and `docs/DEPLOYMENT_TAILSCALE.md`.
- [x] **Final Verification:** `alembic upgrade head` (`0002_add_alerts_table`), `ruff check app tests` (`All checks passed!`), `pytest -v` (**33 passed in 17.22s**, including `test_full_lifecycle_smoke.py` end-to-end smoke test covering `Demand Lead → Search Ring → Mobile PWA Scout Submission → Knockouts → Scoring → TSS/Lease/Permits → Executive Memo → NTP Graduation → Pipeline Chaser`, `test_phase6_memo_and_chaser.py`, and `test_phase6_security_hardening.py`), CLI `run_chaser --dry-run --json` smoke test, `bash -n` on backup/restore scripts, `npm run build` (0 TypeScript errors + `dist/sw.js` & `dist/manifest.webmanifest` in 2.63s), and full Playwright E2E suite (**5 passed in 36.6s** across Phases 3–6, 0 console/API errors).

### Phase 6 Backend Endpoints (`/api/v1/...`)

| Endpoint | Method(s) | Auth / Role Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/search-rings/{id}/comparison-memo` | `POST` | Non-Scout (`VIEWER` PII masked, rate-limited) | Generate 1-page executive comparison memo (Gemini AI or deterministic template fallback) |
| `/api/v1/alerts` | `GET` | All authenticated (`FIELD_SCOUT` scoped) | List pipeline alerts filtered by status, severity, type, or entity |
| `/api/v1/alerts/summary` | `GET` | All authenticated (`FIELD_SCOUT` scoped) | Lightweight open/acknowledged/critical counts for header bell badge |
| `/api/v1/alerts/run-chaser` | `POST` | Admin, Acq Mgr | Run scanner job (dedup/auto-resolve + optional SMTP digest & preview) |
| `/api/v1/alerts/{id}/acknowledge` | `POST` | Admin, Acq, Eng, Legal | Mark alert `ACKNOWLEDGED` with audit log |
| `/api/v1/alerts/{id}/resolve` | `POST` | Admin, Acq, Eng, Legal | Mark alert `RESOLVED` with audit log |

---

## Final Release Verification Summary

| Check | Command | Result |
| :--- | :--- | :--- |
| **Database Schema & Migrations** | `backend/.venv/bin/alembic upgrade head` | `0002_add_alerts_table` (head), 19 tables + GIST indexes |
| **Backend Lint** | `backend/.venv/bin/ruff check app tests` | `All checks passed!` (0 warnings) |
| **Backend Tests + Full Lifecycle Smoke** | `backend/.venv/bin/pytest -v` | **33 passed in 17.22s** |
| **Frontend Type-Check & Production PWA Build** | `cd frontend && npm run build` | `tsc -b && vite build` passed (`2.63s`, `dist/sw.js` + `dist/manifest.webmanifest`) |
| **Playwright Headless E2E (Phases 3–6)** | `cd frontend && npm run test:e2e` | **5 passed in 36.6s** (0 page errors, 0 failed API calls) |
| **CLI Chaser & Backup Scripts** | `python -m app.cli.run_chaser --dry-run --json` & `bash -n scripts/*.sh` | Exit `0`, valid JSON & shell syntax |

---

## Rebrand to VoltBay (with Pumzika Zone)

Rebranded the codebase, UI, seed data, PWA manifest/icons, `pilot-logger/`, ops templates, and docs from **SPARK** to **VoltBay**, naming the rider rest/café/shower ecosystem area **Pumzika Zone**:

- **Kept Stable (Backwards-Compatible):** Root workspace directory (`SPARK/`), original `Site Planner.docx`, PostgreSQL schema (`site_planner`) and table/column names, Alembic migrations (`0001`, `0002`), and `docker-compose.yml` database defaults (`spark` / `spark_dev_password` / `spark_site_planner` and volumes). Existing local `.env` files continue to work unchanged; `.env.example` documents this explicitly while updating `SMTP_FROM_EMAIL` to `voltbay-alerts@localhost` (optional DB renaming is safe only on a fresh volume or after updating `.env`).
- **Logos & PWA Icons:** Added `frontend/public/branding/voltbay-logo-primary.png` (cropped cleanly from `docs/branding/voltbay-logo-primary.png`) to `AppShell`, `LoginScreen`, `HandoffPrintPage`, and `ExecutiveMemoModal`. Generated `pwa-192x192.png`, `pwa-512x512.png`, `apple-touch-icon.png` (`180x180`), and `favicon.png` (`64x64`) from `docs/branding/voltbay-icon-pwa.png`, removed `spark-icon.svg`, and updated `frontend/index.html` and `frontend/vite.config.ts` (`name`: `"VoltBay Site Planner"`, `short_name`: `"VoltBay Scout"`).
- **Backend, Seed & Tests:** Updated `app_name`, Pipeline Chaser digest subjects/copy, Gemini prompts (`voice_ai.py`, `comparison_memo.py`), `enrichment.py` User-Agent, generated site ID prefix (`VB-`), Pilot #1 ID (`VB-KE-NBO-001`), dev emails (`@voltbay.ke`), and dev password (`voltbay-dev-pass`). `backend/app/seed.py` remains idempotent and safely migrates legacy `@spark.ke` / `SPARK-KE-NBO-001` rows if present.

### Rebrand Verification Summary

| Check | Command | Result |
| :--- | :--- | :--- |
| **Idempotent Seed Migration** | `cd backend && .venv/bin/python -m app.seed` | Migrated legacy rows cleanly (`users: 6, rubric_criteria: 14, organizations: 5, demand_leads: 3, search_rings: 2, site_candidates: 4`) |
| **Backend Lint** | `backend/.venv/bin/ruff check backend/app backend/tests` | `All checks passed!` |
| **Backend Pytest Suite** | `cd backend && .venv/bin/pytest -v` | **33 passed in 19.29s** |
| **Frontend Build & PWA Manifest** | `npm --prefix frontend run build` | `tsc -b && vite build` passed (`3.26s`, `dist/sw.js` + `dist/manifest.webmanifest` verified) |
| **Playwright E2E Suite (Phases 3–6)** | `npm --prefix frontend run test:e2e` | **5 passed in 39.4s** |
