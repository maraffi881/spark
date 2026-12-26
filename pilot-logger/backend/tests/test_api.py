from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.services.analytics import get_or_create_settings


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        get_or_create_settings(db)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_health_and_settings_roundtrip(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    s = client.get("/api/v1/settings").json()
    assert s["num_bays"] == 6
    assert s["kes_per_usd"] == 129.0

    upd = client.patch(
        "/api/v1/settings",
        json={"num_bays": 4, "kes_per_usd": 130.0, "kplc_tariff_kes_per_kwh": 25.0},
    )
    assert upd.status_code == 200
    assert upd.json()["num_bays"] == 4
    assert upd.json()["kes_per_usd"] == 130.0


def test_checkin_checkout_math_and_guards(client):
    # Check in Bay 1 at 06:00 UTC (= 09:00 EAT)
    start_dt = datetime(2026, 12, 20, 6, 0, tzinfo=timezone.utc)
    end_dt = start_dt + timedelta(minutes=45)

    r1 = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0712345678",
            "rider_name": "James Mwangi",
            "bike_model": "Roam Air",
            "battery_model": "2.2 kWh LFP",
            "bay_number": 1,
            "started_at": start_dt.isoformat(),
            "start_soc_pct": 20,
            "initial_meter_kwh": 100.5,
        },
    )
    assert r1.status_code == 201
    s1 = r1.json()
    assert s1["rider_phone"] == "+254712345678"
    assert s1["status"] == "ACTIVE"

    # Double-booking Bay 1 must return 409
    dup_bay = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0722000111",
            "bike_model": "Spiro EK1",
            "battery_model": "3.24 kWh Li-ion",
            "bay_number": 1,
            "initial_meter_kwh": 100.5,
        },
    )
    assert dup_bay.status_code == 409

    # Bay out of range must return 400
    bad_bay = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0722000111",
            "bike_model": "Spiro EK1",
            "battery_model": "3.24 kWh Li-ion",
            "bay_number": 9,
            "initial_meter_kwh": 0.0,
        },
    )
    assert bad_bay.status_code == 400

    # Final meter < initial meter must fail
    bad_meter = client.post(
        f"/api/v1/sessions/{s1['id']}/check-out",
        json={"final_meter_kwh": 99.0, "ended_at": end_dt.isoformat()},
    )
    assert bad_meter.status_code == 400

    # Valid checkout with M-Pesa code and mini-economy services
    out = client.post(
        f"/api/v1/sessions/{s1['id']}/check-out",
        json={
            "ended_at": end_dt.isoformat(),
            "final_meter_kwh": 103.0,
            "end_soc_pct": 92,
            "mpesa_code": " slk9x4m2qp ",
            "amount_paid_kes": 100.0,
            "used_cafe": True,
            "used_phone_charge": True,
        },
    )
    assert out.status_code == 200
    done = out.json()
    assert done["status"] == "COMPLETED"
    assert done["kwh_delivered"] == pytest.approx(2.5)
    assert done["dwell_minutes"] == pytest.approx(45.0)
    assert done["mpesa_code"] == "SLK9X4M2QP"
    assert done["payment_status"] == "PAID"

    # Bay suggestion now suggests last meter reading 103.0
    bays = client.get("/api/v1/sessions/bay-suggestions").json()
    bay1 = next(b for b in bays if b["bay_number"] == 1)
    assert bay1["is_occupied"] is False
    assert bay1["last_meter_kwh"] == pytest.approx(103.0)

    # Rider lookup finds James Mwangi
    riders = client.get("/api/v1/riders/lookup?q=712345").json()
    assert len(riders) == 1
    assert riders[0]["rider_name"] == "James Mwangi"
    assert riders[0]["bike_model"] == "Roam Air"

    # Duplicate M-Pesa code on second session returns 409
    r2 = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0722000111",
            "bike_model": "Spiro EK1",
            "battery_model": "3.24 kWh Li-ion",
            "bay_number": 2,
            "started_at": start_dt.isoformat(),
            "initial_meter_kwh": 50.0,
        },
    ).json()
    dup_mpesa = client.post(
        f"/api/v1/sessions/{r2['id']}/check-out",
        json={
            "ended_at": end_dt.isoformat(),
            "final_meter_kwh": 52.0,
            "mpesa_code": "SLK9X4M2QP",
            "amount_paid_kes": 80.0,
        },
    )
    assert dup_mpesa.status_code == 409


def test_unit_economics_dashboard_and_csv_exports(client):
    # Configure deterministic FX = 100 KES/USD, 2 bays, KPLC tariff 20 KES/kWh
    client.patch(
        "/api/v1/settings",
        json={"num_bays": 2, "kes_per_usd": 100.0, "kplc_tariff_kes_per_kwh": 20.0},
    )

    # Day: 2026-12-20
    t1 = datetime(2026, 12, 20, 6, 0, tzinfo=timezone.utc)  # 09:00 EAT
    t2 = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)  # 12:00 EAT

    # Session 1: 2.0 kWh, 40 min, paid 100 KES with M-Pesa, used Cafe
    s1 = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0711111111",
            "bike_model": "Roam Air",
            "battery_model": "2.2 kWh LFP",
            "bay_number": 1,
            "started_at": t1.isoformat(),
            "initial_meter_kwh": 10.0,
        },
    ).json()
    client.post(
        f"/api/v1/sessions/{s1['id']}/check-out",
        json={
            "ended_at": (t1 + timedelta(minutes=40)).isoformat(),
            "final_meter_kwh": 12.0,
            "mpesa_code": "MPESA00001",
            "amount_paid_kes": 100.0,
            "used_cafe": True,
        },
    )

    # Session 2: 3.0 kWh, 60 min, UNRECONCILED (missing M-Pesa code), paid 150 KES, no mini-economy
    s2 = client.post(
        "/api/v1/sessions/check-in",
        json={
            "rider_phone": "0722222222",
            "bike_model": "Spiro EK1",
            "battery_model": "3.24 kWh Li-ion",
            "bay_number": 2,
            "started_at": t2.isoformat(),
            "initial_meter_kwh": 20.0,
        },
    ).json()
    client.post(
        f"/api/v1/sessions/{s2['id']}/check-out",
        json={
            "ended_at": (t2 + timedelta(minutes=60)).isoformat(),
            "final_meter_kwh": 23.0,
            "amount_paid_kes": 150.0,
        },
    )

    # Grid log: 6.0 kWh consumed (vs 5.0 kWh sub-metered => 16.67% loss), 20 KES/kWh = 120 KES cost, 30 min outage
    g = client.post(
        "/api/v1/grid-logs",
        json={
            "log_date": "2026-12-20",
            "opening_meter_kwh": 500.0,
            "closing_meter_kwh": 506.0,
            "outage_minutes": 30,
            "outage_count": 1,
            "outage_notes": "Feeder trip",
        },
    )
    assert g.status_code == 201
    assert g.json()["grid_kwh_consumed"] == pytest.approx(6.0)
    assert g.json()["kplc_cost_kes"] == pytest.approx(120.0)

    # Tenant rent: 50 KES Café
    tr = client.post(
        "/api/v1/tenant-rent",
        json={
            "log_date": "2026-12-20",
            "tenant_type": "CAFE",
            "tenant_name": "Mama Njeri",
            "period_type": "DAILY",
            "amount_kes": 50.0,
            "mpesa_code": "RENT00001",
        },
    )
    assert tr.status_code == 201

    # Operating expense: 80 KES Cleaning
    op = client.post(
        "/api/v1/expenses",
        json={
            "expense_date": "2026-12-20",
            "category": "CLEANING_WATER",
            "description": "Water refill",
            "amount_kes": 80.0,
        },
    )
    assert op.status_code == 201

    dash = client.get(
        "/api/v1/analytics/dashboard?start_date=2026-12-20&end_date=2026-12-20"
    ).json()
    k = dash["kpis"]
    assert k["total_sessions"] == 2
    assert k["sessions_per_day"] == 2.0
    assert k["avg_dwell_minutes"] == 50.0
    assert k["total_kwh_sold"] == 5.0
    assert k["charging_revenue_kes"] == 250.0
    assert k["charging_revenue_usd"] == 2.5
    assert k["revenue_per_bay_kes"] == 125.0
    assert k["revenue_per_bay_usd"] == 1.25
    assert k["mpesa_reconciliation_pct"] == 50.0
    assert k["energy_cost_kes"] == 120.0
    assert k["energy_cost_source"] == "GRID_METER"
    assert k["energy_margin_kes"] == 130.0
    assert k["energy_loss_pct"] == pytest.approx(16.67, abs=0.02)
    assert k["mini_economy_attach_rate_pct"] == 50.0
    assert k["tenant_rent_total_kes"] == 50.0
    assert k["total_opex_kes"] == 80.0
    # NOI = (250 charging + 50 rent) - 120 KPLC - 80 opex = 100 KES = $1.00
    assert k["net_operating_income_kes"] == 100.0
    assert k["net_operating_income_usd"] == 1.0

    # Check EAT hour bucketing (09:00 and 12:00)
    by_hour = {p["hour"]: p for p in dash["dwell_by_hour"]}
    assert by_hour[9]["avg_dwell_minutes"] == 40.0
    assert by_hour[12]["avg_dwell_minutes"] == 60.0

    # Reconcile session 2 via PATCH and confirm 100% reconciliation
    rec = client.patch(f"/api/v1/sessions/{s2['id']}", json={"mpesa_code": "MPESA00002"})
    assert rec.status_code == 200
    assert rec.json()["payment_status"] == "PAID"
    dash2 = client.get(
        "/api/v1/analytics/dashboard?start_date=2026-12-20&end_date=2026-12-20"
    ).json()
    assert dash2["kpis"]["mpesa_reconciliation_pct"] == 100.0

    # Verify all 3 CSV exports return valid CSV headers & data
    for ep in ["sessions.csv", "daily-logs.csv", "unit-economics.csv"]:
        csv_res = client.get(
            f"/api/v1/export/{ep}?start_date=2026-12-20&end_date=2026-12-20"
        )
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        assert len(csv_res.text.splitlines()) >= 3


def test_tailscale_auth_mode_enforced(client, monkeypatch):
    cfg = get_settings()
    monkeypatch.setattr(cfg, "auth_mode", "tailscale")
    monkeypatch.setattr(cfg, "tailscale_allowed_users", "grace@voltbay.ke,investor@voltbay.ke")

    assert client.get("/api/health").status_code == 200
    assert client.get("/api/v1/me").status_code == 401
    assert (
        client.get("/api/v1/me", headers={"Tailscale-User-Login": "stranger@other.org"}).status_code
        == 403
    )
    ok = client.get("/api/v1/me", headers={"Tailscale-User-Login": "grace@voltbay.ke"})
    assert ok.status_code == 200
    assert ok.json()["actor"] == "grace@voltbay.ke"
