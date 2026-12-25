# SPARK Site Planner — Implementation Progress

**Current Status:** Phase 2 Complete (Core Backend API, PostGIS Spatial Engine, Rubric Scoring, 3-Year Cost Delta & Stage-Gate State Machine)  
**Next Up:** Phase 3 — Desktop Web App, Interactive MapLibre GL Map View & Candidate Scoring Workspace (see [implementation-prompts.md](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/docs/implementation-prompts.md))

---

## Architecture & Repository Layout

```text
SPARK/
├── docker-compose.yml              # PostgreSQL 16 + PostGIS (postgis/postgis:16-3.4) + media volume
├── Makefile                        # Dev shortcuts: up, down, migrate, seed, test, backend, frontend
├── .env.example                    # Environment template (copy to .env)
├── docs/
│   ├── site-planner-requirements.md
│   ├── site-planner-data-model.md
│   ├── implementation-prompts.md
│   └── PROGRESS.md                 # This file
├── backend/                        # Python 3.12 + FastAPI + SQLAlchemy 2.0 + GeoAlchemy2 + Alembic
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── alembic/versions/0001_initial_site_planner_schema.py
│   ├── app/
│   │   ├── config.py               # Pydantic settings (DATABASE_URL, AUTH_MODE, STORAGE_BACKEND)
│   │   ├── db.py                   # Async SQLAlchemy engine + site_planner schema Base
│   │   ├── storage.py              # Pluggable StorageBackend (LocalStorageBackend + S3StorageBackend)
│   │   ├── auth.py                 # Tailscale header + JWT dev auth + RBAC role guards
│   │   ├── main.py                 # FastAPI app + CORS + lifespan
│   │   ├── seed.py                 # Idempotent Nairobi demo & v1.0-kenya rubric seed script
│   │   ├── models/                 # enums.py + site_planner.py (all 18 tables + GIST indexes)
│   │   ├── schemas/                # auth.py + domain.py (Pydantic v2 request/response models)
│   │   ├── services/               # audit.py, spatial.py, scoring.py, stage_gate.py
│   │   └── routers/                # health, auth, organizations, demand_leads, search_rings,
│   │                               # candidates, rubrics, map_geojson, audit_logs
│   └── tests/                      # pytest-asyncio integration & unit tests (14 passing)
└── frontend/                       # Vite + React 19 + TypeScript + Tailwind CSS v4 + React Router
    ├── package.json
    ├── vite.config.ts
    └── src/App.tsx                 # Health check shell + /scout PWA placeholder route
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
| `VITE_API_BASE_URL` | `http://localhost:8000` | Backend base URL for Vite frontend |

---

## Seeded Dev Accounts (`jwt_dev` password: `spark-dev-pass`)

| Email | Role | Person |
| :--- | :--- | :--- |
| `admin@spark.ke` | `ADMIN` | Wanjiku Mwangi |
| `acq@spark.ke` | `ACQUISITION_MGR` | Brian Otieno |
| `scout@spark.ke` | `FIELD_SCOUT` | Peter Kamau |
| `engineer@spark.ke` | `ENGINEER` | Faith Chebet |
| `legal@spark.ke` | `LEGAL` | David Njoroge |
| `investor@spark.ke` | `VIEWER` | Elena Lindqvist |

---

## Phase 1 Completed Checklist

- [x] Initialized monorepo (`backend/`, `frontend/`, `docker-compose.yml`, `Makefile`, `.gitignore`, `.env.example`).
- [x] Implemented all 18 `site_planner` tables, PostgreSQL ENUMs, GIST spatial indexes, CHECK constraints, and unique constraints (including `(submitted_by, client_local_id)` on `scout_submissions` for offline PWA idempotency).
- [x] Applied Alembic migration `0001_initial_site_planner` cleanly against PostgreSQL 16 + PostGIS.
- [x] Implemented pluggable `StorageBackend` (`LocalStorageBackend` with path-traversal protection + `S3StorageBackend` for R2/S3).
- [x] Implemented dual-mode auth (`AUTH_MODE=jwt_dev` and `AUTH_MODE=tailscale`) + RBAC guards (`ADMIN_ONLY`, `PIPELINE_WRITERS`, `SCOUT_SUBMITTERS`, `ENGINEER_WRITERS`, `LEGAL_WRITERS`, `ALL_AUTHENTICATED`).
- [x] Implemented `GET /api/health` (live `PostGIS_Version()` + storage check), `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/dev-users`, and `GET /api/auth/users` (Admin-only).
- [x] Seeded idempotent Nairobi demo dataset: `v1.0-kenya` rubric (14 criteria summing strictly to `100.00`), 6 users, 5 organizations, Pilot #1 (`SPARK-KE-NBO-001`), 3 demand leads, 2 search rings, 4 candidates (`KE-NBO-R001-A` Green 88.80 with TSS/lease/6 permits, `B` Amber backup, `C` Mobile PWA Draft, `D` Graveyard lot).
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
