# SPARK Site Planner — Implementation Progress

**Current Status:** Phase 1 Complete (Foundation, PostGIS Schema, Nairobi Seed Data, Auth & Vite Shell)  
**Next Up:** Phase 2 — Core Backend API, PostGIS Spatial Engine, Rubric Math & Stage-Gate Logic (see [implementation-prompts.md](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/docs/implementation-prompts.md))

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
│   │   ├── schemas/                # auth.py (Pydantic v2 response/request models)
│   │   └── routers/                # health.py (/api/health), auth.py (/api/auth/*)
│   └── tests/                      # pytest-asyncio integration & unit tests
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
