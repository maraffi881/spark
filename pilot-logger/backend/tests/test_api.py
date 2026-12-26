from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.database import AppMode, Base, get_app_mode, get_db, get_playground_db
from app.main import app
from app.seed import seed_demo_data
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
            "rider_phone": "0700000101",
            "rider_name": "Sample Rider 01",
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
    assert s1["rider_phone"] == "+254700000101"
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

    # Rider lookup finds Sample Rider 01
    riders = client.get("/api/v1/riders/lookup?q=700000101").json()
    assert len(riders) == 1
    assert riders[0]["rider_name"] == "Sample Rider 01"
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
            "tenant_name": "Station Café",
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
    monkeypatch.setattr(cfg, "tailscale_allowed_users", "attendant@spark.local,investor@spark.local")

    assert client.get("/api/health").status_code == 200
    assert client.get("/api/v1/me").status_code == 401
    assert (
        client.get("/api/v1/me", headers={"Tailscale-User-Login": "stranger@other.org"}).status_code
        == 403
    )
    ok = client.get("/api/v1/me", headers={"Tailscale-User-Login": "attendant@spark.local"})
    assert ok.status_code == 200
    assert ok.json()["actor"] == "attendant@spark.local"


def test_playground_mode_is_isolated_from_live_and_uses_generic_names():
    live_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    play_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    LiveSession = sessionmaker(bind=live_engine, autoflush=False, autocommit=False, future=True)
    PlaySession = sessionmaker(bind=play_engine, autoflush=False, autocommit=False, future=True)
    Base.metadata.create_all(bind=live_engine)
    Base.metadata.create_all(bind=play_engine)

    with LiveSession() as db:
        get_or_create_settings(db)
    with PlaySession() as db:
        seed_demo_data(db, force=False, is_playground=True)

    from fastapi import Depends

    def dual_get_db(mode: AppMode = Depends(get_app_mode)):
        factory = PlaySession if mode == "playground" else LiveSession
        db = factory()
        try:
            yield db
        finally:
            db.close()

    def only_playground_db():
        db = PlaySession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = dual_get_db
    app.dependency_overrides[get_playground_db] = only_playground_db
    try:
        with TestClient(app) as tc:
            # Live starts completely empty
            live_sessions = tc.get("/api/v1/sessions").json()
            assert live_sessions == []
            assert tc.get("/api/v1/me").json()["mode"] == "live"

            # Playground is populated with generic sample riders
            play_headers = {"X-App-Mode": "playground"}
            assert tc.get("/api/v1/me", headers=play_headers).json()["mode"] == "playground"
            play_settings = tc.get("/api/v1/settings", headers=play_headers).json()
            assert play_settings["station_code"] == "PLAYGROUND-001"

            play_sessions = tc.get("/api/v1/sessions", headers=play_headers).json()
            assert len(play_sessions) > 10
            rider_names = {s["rider_name"] for s in play_sessions if s["rider_name"]}
            assert all(name.startswith("Sample Rider ") for name in rider_names)

            # Writing a real session in Live does not leak into Playground, and vice-versa
            live_created = tc.post(
                "/api/v1/sessions/check-in",
                json={
                    "rider_phone": "0700000999",
                    "rider_name": "Real Shift Rider",
                    "bike_model": "Roam Air",
                    "battery_model": "2.2 kWh LFP",
                    "bay_number": 1,
                    "initial_meter_kwh": 10.0,
                },
            )
            assert live_created.status_code == 201

            play_created = tc.post(
                "/api/v1/sessions/check-in",
                headers=play_headers,
                json={
                    "rider_phone": "0700000888",
                    "rider_name": "Sandbox Test Rider",
                    "bike_model": "Spiro EK1",
                    "battery_model": "3.24 kWh Li-ion",
                    "bay_number": 1,
                    "initial_meter_kwh": 2000.0,
                },
            )
            assert play_created.status_code == 201

            # Live still has only 1 session (Real Shift Rider)
            live_after = tc.get("/api/v1/sessions").json()
            assert len(live_after) == 1
            assert live_after[0]["rider_name"] == "Real Shift Rider"

            # Resetting Playground wipes Sandbox Test Rider & re-seeds, while Live is untouched
            reset_res = tc.post("/api/v1/playground/reset")
            assert reset_res.status_code == 200
            assert reset_res.json()["seeded"] is True

            play_after_reset = tc.get("/api/v1/sessions", headers=play_headers).json()
            assert all(s["rider_name"] != "Sandbox Test Rider" for s in play_after_reset)

            live_still_intact = tc.get("/api/v1/sessions").json()
            assert len(live_still_intact) == 1
            assert live_still_intact[0]["rider_name"] == "Real Shift Rider"

            # CSV export via query param mode=playground gets playground- filename prefix
            csv_play = tc.get("/api/v1/export/sessions.csv?mode=playground")
            assert csv_play.status_code == 200
            assert "playground-spark-pilot-sessions" in csv_play.headers["content-disposition"]

            csv_live = tc.get("/api/v1/export/sessions.csv")
            assert csv_live.status_code == 200
            assert "playground-" not in csv_live.headers["content-disposition"]
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=live_engine)
        Base.metadata.drop_all(bind=play_engine)
