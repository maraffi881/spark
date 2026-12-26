"""Deterministic Investor-Ready Unit Economics analytics engine."""

from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from statistics import median
from typing import Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    ChargingSession,
    GridMeterLog,
    OperatingExpense,
    StationSettings,
    TenantRentLog,
)
from app.schemas import (
    BayUtilizationPoint,
    BreakdownItem,
    DailyMetricPoint,
    DashboardKPIs,
    DashboardResponse,
    DwellByHourPoint,
    MonthlyPnLRow,
    ServiceAttachItem,
    StationSettingsRead,
)

# Nairobi operates year-round on East Africa Time (UTC+3, no DST)
EAT = timezone(timedelta(hours=3), name="EAT")

EXPENSE_LABELS: Dict[str, str] = {
    "ATTENDANT_WAGES": "Attendant Wages",
    "SITE_RENT": "Site / School Rent",
    "SECURITY": "Security",
    "INTERNET": "Internet / Wi-Fi",
    "MAINTENANCE": "Charger & Site Maintenance",
    "CLEANING_WATER": "Cleaning & Water",
    "GENERATOR_BACKUP": "Generator / Backup Fuel",
    "CONSUMABLES": "Consumables & Signage",
    "OTHER": "Other Operating Costs",
}

TENANT_LABELS: Dict[str, str] = {
    "CAFE": "Café",
    "MECHANIC": "Mechanic / Bike Repair",
    "SHOWER": "Shower & Restroom",
    "OTHER": "Other Micro-Tenant",
}


def to_eat(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(EAT)


def session_eat_date(dt: datetime) -> date:
    return to_eat(dt).date()


def eat_day_bounds_utc(start_date: date, end_date: date) -> Tuple[datetime, datetime]:
    start_eat = datetime(start_date.year, start_date.month, start_date.day, 0, 0, 0, tzinfo=EAT)
    end_eat = datetime(end_date.year, end_date.month, end_date.day, 23, 59, 59, 999999, tzinfo=EAT)
    return start_eat.astimezone(timezone.utc), end_eat.astimezone(timezone.utc)


def get_or_create_settings(db: Session) -> StationSettings:
    from app.config import get_settings

    row = db.get(StationSettings, 1)
    if row is None:
        cfg = get_settings()
        row = StationSettings(
            id=1,
            station_name=cfg.default_station_name,
            station_code=cfg.default_station_code,
            num_bays=cfg.default_num_bays,
            kes_per_usd=cfg.default_kes_per_usd,
            kplc_tariff_kes_per_kwh=cfg.default_kplc_tariff_kes_per_kwh,
            default_charge_rate_kes_per_kwh=cfg.default_charge_rate_kes_per_kwh,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _round2(value: float) -> float:
    return round(float(value), 2)


def _round3(value: float) -> float:
    return round(float(value), 3)


def _safe_pct(numerator: float, denominator: float) -> float:
    if denominator <= 0:
        return 0.0
    return _round2((numerator / denominator) * 100.0)


def build_dashboard(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> DashboardResponse:
    station = get_or_create_settings(db)
    today_eat = datetime.now(EAT).date()

    if end_date is None:
        end_date = today_eat
    if start_date is None:
        start_date = end_date - timedelta(days=29)
    if start_date > end_date:
        start_date, end_date = end_date, start_date

    days_in_period = (end_date - start_date).days + 1
    fx = station.kes_per_usd if station.kes_per_usd > 0 else 129.0
    tariff = station.kplc_tariff_kes_per_kwh

    # Query sessions with a small UTC padding, then bucket strictly by EAT date
    q_start, q_end = eat_day_bounds_utc(start_date, end_date)
    all_period_sessions = list(
        db.scalars(
            select(ChargingSession)
            .where(ChargingSession.started_at >= q_start, ChargingSession.started_at <= q_end)
            .order_by(ChargingSession.started_at.asc())
        ).all()
    )
    active_sessions_count = len(
        db.scalars(select(ChargingSession).where(ChargingSession.status == "ACTIVE")).all()
    )
    completed = [s for s in all_period_sessions if s.status == "COMPLETED"]

    # Query tenant rent, grid meter, operating expenses in date range
    rent_logs = list(
        db.scalars(
            select(TenantRentLog)
            .where(TenantRentLog.log_date >= start_date, TenantRentLog.log_date <= end_date)
            .order_by(TenantRentLog.log_date.asc())
        ).all()
    )
    grid_logs = list(
        db.scalars(
            select(GridMeterLog)
            .where(GridMeterLog.log_date >= start_date, GridMeterLog.log_date <= end_date)
            .order_by(GridMeterLog.log_date.asc())
        ).all()
    )
    opex_logs = list(
        db.scalars(
            select(OperatingExpense)
            .where(OperatingExpense.expense_date >= start_date, OperatingExpense.expense_date <= end_date)
            .order_by(OperatingExpense.expense_date.asc())
        ).all()
    )

    grid_by_day: Dict[date, GridMeterLog] = {g.log_date: g for g in grid_logs}

    # --- Core Session KPIs ---
    total_sessions = len(completed)
    total_kwh_sold = sum((s.kwh_delivered or 0.0) for s in completed)
    charging_revenue_kes = sum((s.amount_paid_kes or 0.0) for s in completed)
    dwell_values = [s.dwell_minutes for s in completed if s.dwell_minutes is not None]
    avg_dwell = (sum(dwell_values) / len(dwell_values)) if dwell_values else 0.0
    med_dwell = median(dwell_values) if dwell_values else 0.0

    # --- M-Pesa Reconciliation ---
    reconciled_count = 0
    unreconciled_count = 0
    waived_count = 0
    unreconciled_amount_kes = 0.0
    for s in completed:
        if s.payment_status == "WAIVED":
            waived_count += 1
        elif s.mpesa_code and (s.amount_paid_kes or 0.0) > 0:
            reconciled_count += 1
        else:
            unreconciled_count += 1
            unreconciled_amount_kes += s.amount_paid_kes or 0.0

    reconcilable_denom = total_sessions - waived_count
    mpesa_reconciliation_pct = (
        _safe_pct(reconciled_count, reconcilable_denom) if reconcilable_denom > 0 else 100.0 if total_sessions == 0 else 0.0
    )

    # --- Mini-Economy Attach Rate ---
    cafe_cnt = sum(1 for s in completed if s.used_cafe)
    repair_cnt = sum(1 for s in completed if s.used_bike_repair)
    shower_cnt = sum(1 for s in completed if s.used_shower)
    phone_cnt = sum(1 for s in completed if s.used_phone_charge)
    any_attach_cnt = sum(
        1
        for s in completed
        if (s.used_cafe or s.used_bike_repair or s.used_shower or s.used_phone_charge)
    )

    service_attach_breakdown = [
        ServiceAttachItem(
            key="cafe", label="Café", count=cafe_cnt, attach_rate_pct=_safe_pct(cafe_cnt, total_sessions)
        ),
        ServiceAttachItem(
            key="bike_repair",
            label="Bike Repair",
            count=repair_cnt,
            attach_rate_pct=_safe_pct(repair_cnt, total_sessions),
        ),
        ServiceAttachItem(
            key="shower",
            label="Shower",
            count=shower_cnt,
            attach_rate_pct=_safe_pct(shower_cnt, total_sessions),
        ),
        ServiceAttachItem(
            key="phone_charge",
            label="Phone Charge",
            count=phone_cnt,
            attach_rate_pct=_safe_pct(phone_cnt, total_sessions),
        ),
    ]

    # --- Energy Cost & Margin ---
    # Prefer actual daily KPLC meter logs where logged; estimate remaining session days with tariff.
    sessions_by_day: Dict[date, List[ChargingSession]] = defaultdict(list)
    for s in completed:
        sessions_by_day[session_eat_date(s.started_at)].append(s)

    rent_by_day: Dict[date, float] = defaultdict(float)
    for r in rent_logs:
        rent_by_day[r.log_date] += r.amount_kes

    opex_by_day: Dict[date, float] = defaultdict(float)
    for o in opex_logs:
        opex_by_day[o.expense_date] += o.amount_kes

    grid_kwh_total = sum(g.grid_kwh_consumed for g in grid_logs)
    total_outage_minutes = sum(g.outage_minutes for g in grid_logs)
    total_outage_count = sum(g.outage_count for g in grid_logs)

    has_grid_days = 0
    estimated_days = 0
    total_energy_cost_kes = 0.0
    daily_series: List[DailyMetricPoint] = []

    monthly_buckets: Dict[str, Dict[str, float]] = defaultdict(
        lambda: {
            "sessions": 0,
            "kwh_sold": 0.0,
            "charging_revenue_kes": 0.0,
            "tenant_rent_kes": 0.0,
            "kplc_cost_kes": 0.0,
            "opex_kes": 0.0,
        }
    )

    for offset in range(days_in_period):
        d = start_date + timedelta(days=offset)
        day_sessions = sessions_by_day.get(d, [])
        day_kwh = sum((s.kwh_delivered or 0.0) for s in day_sessions)
        day_rev = sum((s.amount_paid_kes or 0.0) for s in day_sessions)
        day_rent = rent_by_day.get(d, 0.0)
        day_opex = opex_by_day.get(d, 0.0)
        day_attach_cnt = sum(
            1
            for s in day_sessions
            if (s.used_cafe or s.used_bike_repair or s.used_shower or s.used_phone_charge)
        )

        g = grid_by_day.get(d)
        if g is not None:
            day_grid_kwh = g.grid_kwh_consumed
            day_kplc_cost = g.kplc_cost_kes
            has_grid_days += 1
        else:
            day_grid_kwh = 0.0
            day_kplc_cost = day_kwh * tariff
            if day_kwh > 0:
                estimated_days += 1

        total_energy_cost_kes += day_kplc_cost
        day_margin = day_rev - day_kplc_cost

        daily_series.append(
            DailyMetricPoint(
                date=d.isoformat(),
                sessions=len(day_sessions),
                kwh_sold=_round3(day_kwh),
                charging_revenue_kes=_round2(day_rev),
                tenant_rent_kes=_round2(day_rent),
                grid_kwh=_round3(day_grid_kwh),
                kplc_cost_kes=_round2(day_kplc_cost),
                energy_margin_kes=_round2(day_margin),
                opex_kes=_round2(day_opex),
                outage_minutes=g.outage_minutes if g else 0,
                attach_rate_pct=_safe_pct(day_attach_cnt, len(day_sessions)),
            )
        )

        month_key = d.strftime("%Y-%m")
        mb = monthly_buckets[month_key]
        mb["sessions"] += len(day_sessions)
        mb["kwh_sold"] += day_kwh
        mb["charging_revenue_kes"] += day_rev
        mb["tenant_rent_kes"] += day_rent
        mb["kplc_cost_kes"] += day_kplc_cost
        mb["opex_kes"] += day_opex

    if has_grid_days > 0 and estimated_days == 0:
        cost_source = "GRID_METER"
    elif has_grid_days > 0 and estimated_days > 0:
        cost_source = "HYBRID"
    else:
        cost_source = "ESTIMATED_TARIFF"

    # Energy loss compares grid meter kWh vs session sub-meter kWh on days with grid meter logs
    matched_grid_kwh = sum(g.grid_kwh_consumed for g in grid_logs)
    matched_session_kwh = sum(
        (s.kwh_delivered or 0.0)
        for d, g in grid_by_day.items()
        for s in sessions_by_day.get(d, [])
    )
    energy_loss_pct: Optional[float] = None
    if matched_grid_kwh > 0:
        energy_loss_pct = _round2(((matched_grid_kwh - matched_session_kwh) / matched_grid_kwh) * 100.0)

    energy_margin_kes = charging_revenue_kes - total_energy_cost_kes
    tenant_rent_total_kes = sum(r.amount_kes for r in rent_logs)
    total_revenue_kes = charging_revenue_kes + tenant_rent_total_kes
    total_opex_kes = sum(o.amount_kes for o in opex_logs)
    net_operating_income_kes = total_revenue_kes - total_energy_cost_kes - total_opex_kes

    # Grid uptime based on 16 operating hours/day (or 24h? Use 24h = 1440 min/day for clarity with KPLC logs)
    grid_total_minutes = max(len(grid_logs), 1) * 1440 if grid_logs else days_in_period * 1440
    grid_uptime_pct = _round2(max(0.0, (1.0 - (total_outage_minutes / grid_total_minutes)) * 100.0))

    # --- Dwell Time by Hour of Day (EAT) ---
    hour_buckets: Dict[int, List[ChargingSession]] = defaultdict(list)
    for s in completed:
        h = to_eat(s.started_at).hour
        hour_buckets[h].append(s)

    active_hours = sorted(set(range(6, 22)) | set(hour_buckets.keys()))
    dwell_by_hour: List[DwellByHourPoint] = []
    for h in active_hours:
        hs = hour_buckets.get(h, [])
        h_dwell = [s.dwell_minutes for s in hs if s.dwell_minutes is not None]
        h_kwh = [s.kwh_delivered for s in hs if s.kwh_delivered is not None]
        dwell_by_hour.append(
            DwellByHourPoint(
                hour=h,
                label=f"{h:02d}:00",
                session_count=len(hs),
                avg_dwell_minutes=_round2(sum(h_dwell) / len(h_dwell)) if h_dwell else 0.0,
                avg_kwh=_round2(sum(h_kwh) / len(h_kwh)) if h_kwh else 0.0,
            )
        )

    # --- Revenue & Utilization by Bay ---
    max_bay = max([station.num_bays] + [s.bay_number for s in completed])
    bay_buckets: Dict[int, List[ChargingSession]] = defaultdict(list)
    for s in completed:
        bay_buckets[s.bay_number].append(s)

    bay_utilization: List[BayUtilizationPoint] = []
    for bay in range(1, max_bay + 1):
        bs = bay_buckets.get(bay, [])
        b_rev = sum((s.amount_paid_kes or 0.0) for s in bs)
        b_kwh = sum((s.kwh_delivered or 0.0) for s in bs)
        b_dwell = [s.dwell_minutes for s in bs if s.dwell_minutes is not None]
        bay_utilization.append(
            BayUtilizationPoint(
                bay_number=bay,
                sessions=len(bs),
                kwh_sold=_round2(b_kwh),
                revenue_kes=_round2(b_rev),
                revenue_usd=_round2(b_rev / fx),
                avg_dwell_minutes=_round2(sum(b_dwell) / len(b_dwell)) if b_dwell else 0.0,
            )
        )

    # --- Monthly Station P&L ---
    monthly_pnl: List[MonthlyPnLRow] = []
    for month_key in sorted(monthly_buckets.keys()):
        mb = monthly_buckets[month_key]
        m_total_rev = mb["charging_revenue_kes"] + mb["tenant_rent_kes"]
        m_energy_margin = mb["charging_revenue_kes"] - mb["kplc_cost_kes"]
        m_noi = m_total_rev - mb["kplc_cost_kes"] - mb["opex_kes"]
        monthly_pnl.append(
            MonthlyPnLRow(
                month=month_key,
                sessions=int(mb["sessions"]),
                kwh_sold=_round2(mb["kwh_sold"]),
                charging_revenue_kes=_round2(mb["charging_revenue_kes"]),
                tenant_rent_kes=_round2(mb["tenant_rent_kes"]),
                total_revenue_kes=_round2(m_total_rev),
                total_revenue_usd=_round2(m_total_rev / fx),
                kplc_cost_kes=_round2(mb["kplc_cost_kes"]),
                energy_margin_kes=_round2(m_energy_margin),
                operating_expenses_kes=_round2(mb["opex_kes"]),
                net_operating_income_kes=_round2(m_noi),
                net_operating_income_usd=_round2(m_noi / fx),
                margin_pct=_safe_pct(m_noi, m_total_rev),
            )
        )

    # --- Breakdowns ---
    opex_totals: Dict[str, float] = defaultdict(float)
    for o in opex_logs:
        opex_totals[o.category] += o.amount_kes
    expense_breakdown = [
        BreakdownItem(
            key=cat,
            label=EXPENSE_LABELS.get(cat, cat),
            amount_kes=_round2(amt),
            amount_usd=_round2(amt / fx),
            share_pct=_safe_pct(amt, total_opex_kes),
        )
        for cat, amt in sorted(opex_totals.items(), key=lambda item: item[1], reverse=True)
    ]

    tenant_totals: Dict[str, float] = defaultdict(float)
    for r in rent_logs:
        tenant_totals[r.tenant_type] += r.amount_kes
    tenant_rent_breakdown = [
        BreakdownItem(
            key=tt,
            label=TENANT_LABELS.get(tt, tt),
            amount_kes=_round2(amt),
            amount_usd=_round2(amt / fx),
            share_pct=_safe_pct(amt, tenant_rent_total_kes),
        )
        for tt, amt in sorted(tenant_totals.items(), key=lambda item: item[1], reverse=True)
    ]

    bike_mix = dict(Counter(s.bike_model for s in completed).most_common(8))

    num_bays = max(station.num_bays, 1)
    rev_per_bay_kes = charging_revenue_kes / num_bays

    kpis = DashboardKPIs(
        total_sessions=total_sessions,
        active_sessions=active_sessions_count,
        sessions_per_day=_round2(total_sessions / days_in_period),
        avg_dwell_minutes=_round2(avg_dwell),
        median_dwell_minutes=_round2(med_dwell),
        total_kwh_sold=_round2(total_kwh_sold),
        kwh_sold_per_day=_round2(total_kwh_sold / days_in_period),
        avg_kwh_per_session=_round2(total_kwh_sold / total_sessions) if total_sessions else 0.0,
        charging_revenue_kes=_round2(charging_revenue_kes),
        charging_revenue_usd=_round2(charging_revenue_kes / fx),
        revenue_per_bay_kes=_round2(rev_per_bay_kes),
        revenue_per_bay_usd=_round2(rev_per_bay_kes / fx),
        revenue_per_bay_per_day_kes=_round2(rev_per_bay_kes / days_in_period),
        effective_kes_per_kwh=_round2(charging_revenue_kes / total_kwh_sold) if total_kwh_sold else 0.0,
        mpesa_reconciled_count=reconciled_count,
        mpesa_unreconciled_count=unreconciled_count,
        mpesa_waived_count=waived_count,
        mpesa_reconciliation_pct=mpesa_reconciliation_pct,
        unreconciled_amount_kes=_round2(unreconciled_amount_kes),
        grid_kwh_total=_round2(grid_kwh_total),
        energy_cost_kes=_round2(total_energy_cost_kes),
        energy_cost_usd=_round2(total_energy_cost_kes / fx),
        energy_cost_source=cost_source,
        energy_loss_pct=energy_loss_pct,
        energy_margin_kes=_round2(energy_margin_kes),
        energy_margin_usd=_round2(energy_margin_kes / fx),
        energy_margin_pct=_safe_pct(energy_margin_kes, charging_revenue_kes),
        mini_economy_attach_count=any_attach_cnt,
        mini_economy_attach_rate_pct=_safe_pct(any_attach_cnt, total_sessions),
        tenant_rent_total_kes=_round2(tenant_rent_total_kes),
        tenant_rent_total_usd=_round2(tenant_rent_total_kes / fx),
        total_revenue_kes=_round2(total_revenue_kes),
        total_revenue_usd=_round2(total_revenue_kes / fx),
        total_opex_kes=_round2(total_opex_kes),
        total_opex_usd=_round2(total_opex_kes / fx),
        net_operating_income_kes=_round2(net_operating_income_kes),
        net_operating_income_usd=_round2(net_operating_income_kes / fx),
        net_margin_pct=_safe_pct(net_operating_income_kes, total_revenue_kes),
        total_outage_minutes=total_outage_minutes,
        outage_count=total_outage_count,
        grid_uptime_pct=grid_uptime_pct,
    )

    return DashboardResponse(
        station=StationSettingsRead.model_validate(station),
        start_date=start_date,
        end_date=end_date,
        days_in_period=days_in_period,
        kpis=kpis,
        service_attach_breakdown=service_attach_breakdown,
        daily_series=daily_series,
        dwell_by_hour=dwell_by_hour,
        bay_utilization=bay_utilization,
        monthly_pnl=monthly_pnl,
        expense_breakdown=expense_breakdown,
        tenant_rent_breakdown=tenant_rent_breakdown,
        bike_model_mix=bike_mix,
    )
