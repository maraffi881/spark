# VoltBay Pilot #1 — Session & Unit Economics Logger

Lightweight, standalone web application for VoltBay's Nairobi vocational school pilot where stations provide the chargers and operations run semi-manually.

Built with **FastAPI + SQLAlchemy (SQLite or PostgreSQL) + mobile/tablet-friendly Vite/React + Tailwind CSS**, deployable behind **Tailscale Serve**.

## Features

1. **Fast Attendant Check-In / Check-Out Desk (Phone & Tablet Friendly)**
   - Live bay status grid (Bays 1..N) with elapsed charging timers.
   - Phone lookup auto-fills returning riders' name, bike model, and battery model.
   - Initial meter reading auto-populates from the bay's last checkout reading.
   - Check-out auto-calculates **kWh delivered**, **dwell minutes**, and suggested KES amount.
   - M-Pesa transaction code normalization + duplicate code prevention + quick reconciliation queue for missing codes.
   - 1-tap checkboxes for wait-time mini-economy services: **Café**, **Bike Repair**, **Shower**, **Phone Charge**.

2. **Daily Tenant & Expense Log**
   - Micro-tenant rent collection (Daily / Weekly / Monthly presets for Café, Mechanic, Shower, Other).
   - Daily KPLC main meter readings (auto-calculates kWh consumed & estimated cost, optional bill override) + outage duration & count tracking.
   - Station operating expenses (wages, site rent, security, internet, maintenance, cleaning/water, generator fuel, consumables).

3. **Investor-Ready Unit Economics Dashboard**
   - Interactive charts, date-range presets (`7D`, `14D`, `30D`, `60D`, custom), print/PDF stylesheet, and **CSV exports** (`unit-economics.csv`, `sessions.csv`, `daily-logs.csv`).
   - Metrics: Sessions/day, Average dwell time by hour of day (EAT), kWh sold/day, Revenue per bay (KES & USD), M-Pesa reconciliation completeness, Energy margin (Revenue − KPLC cost + grid loss %), Mini-economy attach rate %, and Monthly station P&L.

## Local Development

### Backend (FastAPI + SQLite)
```bash
cd pilot-logger/backend
# Create a venv or use an existing Python 3.9+ environment with requirements.txt installed
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Optional: seed 35 days of realistic Nairobi pilot data
python -m app.seed

# Start API on port 8001
uvicorn app.main:app --reload --port 8001
```

### Frontend (Vite + React)
```bash
cd pilot-logger/frontend
npm install
npm run dev
```
Open `http://localhost:5174` (Vite proxies `/api` to `http://127.0.0.1:8001`).

### Run Backend Tests
```bash
cd pilot-logger/backend
pytest -v
```

## Production Deployment (Tailscale)

See [deploy/DEPLOYMENT_TAILSCALE.md](deploy/DEPLOYMENT_TAILSCALE.md) for single-command Docker Compose + `tailscale serve` setup with zero exposed public ports.
