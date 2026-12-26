"""Idempotent Playground sample seed data (last 35 days) using generic synthetic identities."""

import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    ChargingSession,
    GridMeterLog,
    OperatingExpense,
    TenantRentLog,
)
from app.services.analytics import EAT, get_or_create_settings


RIDERS = [
    ("+254700000101", "Sample Rider 01", "Roam Air", "2.2 kWh LFP"),
    ("+254700000102", "Sample Rider 02", "Spiro EK1", "3.24 kWh Li-ion"),
    ("+254700000103", "Sample Rider 03", "Ampersand", "2.4 kWh LFP"),
    ("+254700000104", "Sample Rider 04", "Roam Air", "Dual 2.2 kWh"),
    ("+254700000105", "Sample Rider 05", "Arc Ride", "2.6 kWh Li-ion"),
    ("+254700000106", "Sample Rider 06", "Spiro EK1", "3.24 kWh Li-ion"),
    ("+254700000107", "Sample Rider 07", "Roam Air", "2.2 kWh LFP"),
    ("+254700000108", "Sample Rider 08", "Ampersand", "2.4 kWh LFP"),
    ("+254700000109", "Sample Rider 09", "BasiGo E-Boda", "2.8 kWh LFP"),
    ("+254700000110", "Sample Rider 10", "Roam Air", "Dual 2.2 kWh"),
    ("+254700000111", "Sample Rider 11", "Spiro EK1", "3.24 kWh Li-ion"),
    ("+254700000112", "Sample Rider 12", "Arc Ride", "2.6 kWh Li-ion"),
    ("+254700000113", "Sample Rider 13", "Ampersand", "2.4 kWh LFP"),
    ("+254700000114", "Sample Rider 14", "Roam Air", "2.2 kWh LFP"),
]

# Typical arrival hours weighted toward boda morning, midday, and evening peaks
HOUR_WEIGHTS = [
    (6, 2), (7, 5), (8, 8), (9, 7), (10, 5), (11, 5),
    (12, 8), (13, 9), (14, 7), (15, 5), (16, 6), (17, 9),
    (18, 10), (19, 6), (20, 3),
]


def _make_mpesa_code(rng: random.Random, idx: int) -> str:
    prefix = rng.choice(["SL", "SM", "SK", "TA", "TB"])
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    tail = "".join(rng.choice(chars) for _ in range(6))
    return f"{prefix}{idx % 9}{tail}{idx % 10}"


def seed_demo_data(db: Session, force: bool = False, is_playground: bool = False) -> dict:
    station = get_or_create_settings(db)
    existing_sessions = db.scalar(select(func.count(ChargingSession.id))) or 0
    if existing_sessions > 0 and not force:
        if is_playground and station.station_code != "PLAYGROUND-001":
            station.station_name = "SPARK Pilot #1 — Playground Sandbox"
            station.station_code = "PLAYGROUND-001"
            db.commit()
        return {
            "seeded": False,
            "reason": f"Database already contains {existing_sessions} sessions.",
        }

    if is_playground:
        cfg = get_settings()
        station.station_name = "SPARK Pilot #1 — Playground Sandbox"
        station.station_code = "PLAYGROUND-001"
        station.num_bays = cfg.default_num_bays
        station.kes_per_usd = cfg.default_kes_per_usd
        station.kplc_tariff_kes_per_kwh = cfg.default_kplc_tariff_kes_per_kwh
        station.default_charge_rate_kes_per_kwh = cfg.default_charge_rate_kes_per_kwh
        station.default_cafe_rent_kes = 500.0
        station.default_mechanic_rent_kes = 600.0
        station.default_shower_rent_kes = 350.0

    if force:
        db.query(ChargingSession).delete()
        db.query(TenantRentLog).delete()
        db.query(GridMeterLog).delete()
        db.query(OperatingExpense).delete()
        db.commit()

    rng = random.Random(202601)
    now_eat = datetime.now(EAT)
    today_eat = now_eat.date()
    days_back = 35
    start_day = today_eat - timedelta(days=days_back - 1)

    hours = [h for h, _ in HOUR_WEIGHTS]
    weights = [w for _, w in HOUR_WEIGHTS]

    # Cumulative sub-meters per bay and main KPLC grid meter
    bay_meters = {bay: round(1200.0 + bay * 45.0, 2) for bay in range(1, station.num_bays + 1)}
    grid_meter = 14850.0
    mpesa_seq = 100

    sessions_created = 0
    rent_created = 0
    grid_created = 0
    opex_created = 0

    for offset in range(days_back):
        d = start_day + timedelta(days=offset)
        is_today = d == today_eat
        is_weekend = d.weekday() >= 5
        # Gradual ramp-up over the 35-day pilot so charts show credible growth
        ramp = 0.72 + (offset / max(days_back - 1, 1)) * 0.45
        base_sessions = rng.randint(14, 21) if not is_weekend else rng.randint(9, 15)
        n_sessions = max(5, int(round(base_sessions * ramp)))
        if is_today:
            n_sessions = max(4, min(n_sessions, 8))

        day_session_kwh = 0.0
        for s_idx in range(n_sessions):
            bay = (s_idx % station.num_bays) + 1
            rider_phone, rider_name, bike_model, battery_model = rng.choice(RIDERS)

            if is_today:
                hour = max(6, min(now_eat.hour - 1, rng.randint(6, 11)))
            else:
                hour = rng.choices(hours, weights=weights, k=1)[0]
            minute = rng.randint(0, 55)
            start_eat = datetime(d.year, d.month, d.day, hour, minute, tzinfo=EAT)

            # Dwell time varies slightly by hour: lunch & evening slightly longer due to queues
            base_dwell = 52 if hour in (12, 13, 17, 18) else 41
            dwell_min = max(18.0, round(rng.gauss(base_dwell, 12), 1))
            end_eat = start_eat + timedelta(minutes=dwell_min)

            if "Dual" in battery_model:
                kwh = round(rng.uniform(2.8, 4.1), 2)
            elif "3.24" in battery_model:
                kwh = round(rng.uniform(1.9, 3.0), 2)
            else:
                kwh = round(rng.uniform(1.3, 2.2), 2)

            start_soc = round(rng.uniform(12, 38), 0)
            end_soc = min(100.0, round(start_soc + kwh * rng.uniform(26, 33), 0))

            init_meter = bay_meters[bay]
            final_meter = round(init_meter + kwh, 3)
            bay_meters[bay] = final_meter
            day_session_kwh += kwh

            rate = station.default_charge_rate_kes_per_kwh + rng.choice([-2.0, 0.0, 0.0, 2.0])
            amount_kes = round((kwh * rate) / 5.0) * 5.0

            # ~93% clean M-Pesa reconciliation, ~5% missing code, ~2% waived
            roll = rng.random()
            if roll < 0.93:
                mpesa_seq += 1
                mpesa_code = _make_mpesa_code(rng, mpesa_seq)
                payment_status = "PAID"
            elif roll < 0.98:
                mpesa_code = None
                payment_status = "UNRECONCILED"
            else:
                mpesa_code = None
                amount_kes = 0.0
                payment_status = "WAIVED"

            # Wait-time mini-economy attach rates (~58% overall)
            used_cafe = rng.random() < 0.36
            used_bike_repair = rng.random() < 0.14
            used_shower = rng.random() < (0.16 if hour >= 14 else 0.07)
            used_phone_charge = rng.random() < 0.25

            db.add(
                ChargingSession(
                    rider_phone=rider_phone,
                    rider_name=rider_name,
                    bike_model=bike_model,
                    battery_model=battery_model,
                    bay_number=bay,
                    status="COMPLETED",
                    started_at=start_eat.astimezone(timezone.utc),
                    ended_at=end_eat.astimezone(timezone.utc),
                    start_soc_pct=start_soc,
                    end_soc_pct=end_soc,
                    initial_meter_kwh=init_meter,
                    final_meter_kwh=final_meter,
                    kwh_delivered=round(final_meter - init_meter, 3),
                    dwell_minutes=round((end_eat - start_eat).total_seconds() / 60.0, 1),
                    mpesa_code=mpesa_code,
                    amount_paid_kes=amount_kes,
                    payment_status=payment_status,
                    used_cafe=used_cafe,
                    used_bike_repair=used_bike_repair,
                    used_shower=used_shower,
                    used_phone_charge=used_phone_charge,
                    notes="Sample training session" if payment_status == "WAIVED" else None,
                    checked_in_by=rng.choice(["attendant-a@demo.local", "attendant-b@demo.local"]),
                    checked_out_by=rng.choice(["attendant-a@demo.local", "attendant-b@demo.local"]),
                )
            )
            sessions_created += 1

        # Grid / KPLC meter reading (includes ~8–11% charger conversion + lighting loss)
        if not is_today:
            loss_factor = rng.uniform(1.07, 1.12)
            aux_load_kwh = rng.uniform(2.5, 4.5)  # canopy lights, fan, phone charge
            grid_kwh = round(day_session_kwh * loss_factor + aux_load_kwh, 2)
            opening = round(grid_meter, 2)
            closing = round(opening + grid_kwh, 2)
            grid_meter = closing

            outage_roll = rng.random()
            if outage_roll < 0.14:
                outage_min = rng.randint(18, 95)
                outage_cnt = rng.choice([1, 1, 2])
                outage_note = rng.choice(
                    [
                        "KPLC feeder trip on Ngong Rd line",
                        "Brief voltage dip / breaker reset",
                        "Scheduled transformer maintenance window",
                    ]
                )
            else:
                outage_min = 0
                outage_cnt = 0
                outage_note = None

            db.add(
                GridMeterLog(
                    log_date=d,
                    opening_meter_kwh=opening,
                    closing_meter_kwh=closing,
                    grid_kwh_consumed=round(closing - opening, 3),
                    tariff_used_kes_per_kwh=station.kplc_tariff_kes_per_kwh,
                    kplc_cost_kes=round((closing - opening) * station.kplc_tariff_kes_per_kwh, 2),
                    cost_is_override=False,
                    outage_minutes=outage_min,
                    outage_count=outage_cnt,
                    outage_notes=outage_note,
                    logged_by="attendant-a@demo.local",
                )
            )
            grid_created += 1

        # Micro-tenant rent (daily Café & Shower, weekly Mechanic collected Mondays)
        if not is_today or now_eat.hour >= 10:
            mpesa_seq += 1
            db.add(
                TenantRentLog(
                    log_date=d,
                    tenant_type="CAFE",
                    tenant_name="Sample Café Stall",
                    period_type="DAILY",
                    period_start=d,
                    period_end=d,
                    amount_kes=station.default_cafe_rent_kes,
                    mpesa_code=_make_mpesa_code(rng, mpesa_seq),
                    logged_by="attendant-a@demo.local",
                )
            )
            rent_created += 1

            mpesa_seq += 1
            db.add(
                TenantRentLog(
                    log_date=d,
                    tenant_type="SHOWER",
                    tenant_name="Sample Wash & Shower",
                    period_type="DAILY",
                    period_start=d,
                    period_end=d,
                    amount_kes=station.default_shower_rent_kes,
                    mpesa_code=_make_mpesa_code(rng, mpesa_seq),
                    logged_by="attendant-a@demo.local",
                )
            )
            rent_created += 1

        if d.weekday() == 0:
            mpesa_seq += 1
            db.add(
                TenantRentLog(
                    log_date=d,
                    tenant_type="MECHANIC",
                    tenant_name="Sample Mechanic Bay",
                    period_type="WEEKLY",
                    period_start=d,
                    period_end=d + timedelta(days=6),
                    amount_kes=station.default_mechanic_rent_kes * 6,
                    mpesa_code=_make_mpesa_code(rng, mpesa_seq),
                    notes="Weekly stall rent (Mon–Sat)",
                    logged_by="attendant-b@demo.local",
                )
            )
            rent_created += 1

        # Monthly & recurring Operating Expenses logged on the 1st (and first day of window)
        if d.day == 1 or offset == 0:
            prorate = 1.0 if d.day == 1 else round((30 - d.day + 1) / 30.0, 2)
            prorate = max(0.35, min(1.0, prorate))
            monthly_items = [
                ("ATTENDANT_WAGES", "2x Station attendants (day & evening shifts)", 42000.0),
                ("SITE_RENT", "Vocational school pilot bay lease", 18000.0),
                ("SECURITY", "Overnight askari / CCTV monitoring", 9500.0),
                ("INTERNET", "Safaricom 5G router & tablet bundle", 3500.0),
                ("CLEANING_WATER", "Nairobi Water & washroom supplies", 4000.0),
            ]
            for cat, desc, amt in monthly_items:
                db.add(
                    OperatingExpense(
                        expense_date=d,
                        category=cat,
                        description=desc if d.day == 1 else f"{desc} (prorated)",
                        amount_kes=round((amt * prorate) / 50.0) * 50.0,
                        is_recurring_monthly=True,
                        logged_by="ops@demo.local",
                    )
                )
                opex_created += 1

        # Occasional maintenance / consumables
        if offset in (9, 21, 29):
            item = rng.choice(
                [
                    ("MAINTENANCE", "Anderson plug & charger cable inspection", 2800.0),
                    ("CONSUMABLES", "QR bay signage & logbook supplies", 1400.0),
                    ("MAINTENANCE", "Circuit breaker replacement (Bay 3)", 3200.0),
                ]
            )
            db.add(
                OperatingExpense(
                    expense_date=d,
                    category=item[0],
                    description=item[1],
                    amount_kes=item[2],
                    is_recurring_monthly=False,
                    logged_by="attendant-b@demo.local",
                )
            )
            opex_created += 1

    # Add 2 live ACTIVE sessions right now on Bays 2 and 5 so the attendant desk feels alive!
    live_specs = [
        (2, RIDERS[0], 34, 21.0),
        (5, RIDERS[3], 18, 28.0),
    ]
    for bay, (phone, name, bike, batt), mins_ago, soc in live_specs:
        started_at = datetime.now(timezone.utc) - timedelta(minutes=mins_ago)
        db.add(
            ChargingSession(
                rider_phone=phone,
                rider_name=name,
                bike_model=bike,
                battery_model=batt,
                bay_number=bay,
                status="ACTIVE",
                started_at=started_at,
                start_soc_pct=soc,
                initial_meter_kwh=bay_meters[bay],
                payment_status="PENDING",
                checked_in_by="attendant-a@demo.local",
            )
        )
        sessions_created += 1

    db.commit()
    return {
        "seeded": True,
        "sessions_created": sessions_created,
        "tenant_rent_logs_created": rent_created,
        "grid_meter_logs_created": grid_created,
        "operating_expenses_created": opex_created,
    }


if __name__ == "__main__":
    from app.database import SessionLocal, init_db

    init_db()
    with SessionLocal() as session:
        result = seed_demo_data(session, force=False)
        print(result)
