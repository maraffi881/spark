"""Investor-ready CSV exporters for sessions, daily logs, and unit economics P&L."""

import csv
import io
from datetime import date
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ChargingSession, GridMeterLog, OperatingExpense, TenantRentLog
from app.services.analytics import build_dashboard, eat_day_bounds_utc, to_eat


def export_sessions_csv(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> str:
    stmt = select(ChargingSession).order_by(ChargingSession.started_at.desc())
    if start_date and end_date:
        q_start, q_end = eat_day_bounds_utc(start_date, end_date)
        stmt = stmt.where(ChargingSession.started_at >= q_start, ChargingSession.started_at <= q_end)
    sessions = list(db.scalars(stmt).all())

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Session ID",
            "Status",
            "Bay",
            "Date (EAT)",
            "Start Time (EAT)",
            "End Time (EAT)",
            "Dwell Minutes",
            "Rider Name",
            "Rider Phone",
            "Bike Model",
            "Battery Model",
            "Start SoC %",
            "End SoC %",
            "Initial Meter kWh",
            "Final Meter kWh",
            "kWh Delivered",
            "M-Pesa Code",
            "Amount Paid (KES)",
            "Payment Status",
            "Used Cafe",
            "Used Bike Repair",
            "Used Shower",
            "Used Phone Charge",
            "Checked In By",
            "Checked Out By",
            "Notes",
        ]
    )
    for s in sessions:
        start_eat = to_eat(s.started_at)
        end_eat = to_eat(s.ended_at) if s.ended_at else None
        writer.writerow(
            [
                s.id,
                s.status,
                s.bay_number,
                start_eat.date().isoformat(),
                start_eat.strftime("%Y-%m-%d %H:%M"),
                end_eat.strftime("%Y-%m-%d %H:%M") if end_eat else "",
                round(s.dwell_minutes, 1) if s.dwell_minutes is not None else "",
                s.rider_name or "",
                s.rider_phone,
                s.bike_model,
                s.battery_model,
                s.start_soc_pct if s.start_soc_pct is not None else "",
                s.end_soc_pct if s.end_soc_pct is not None else "",
                s.initial_meter_kwh,
                s.final_meter_kwh if s.final_meter_kwh is not None else "",
                s.kwh_delivered if s.kwh_delivered is not None else "",
                s.mpesa_code or "",
                s.amount_paid_kes if s.amount_paid_kes is not None else "",
                s.payment_status,
                "Yes" if s.used_cafe else "No",
                "Yes" if s.used_bike_repair else "No",
                "Yes" if s.used_shower else "No",
                "Yes" if s.used_phone_charge else "No",
                s.checked_in_by or "",
                s.checked_out_by or "",
                s.notes or "",
            ]
        )
    return buf.getvalue()


def export_daily_logs_csv(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> str:
    rent_stmt = select(TenantRentLog).order_by(TenantRentLog.log_date.desc())
    grid_stmt = select(GridMeterLog).order_by(GridMeterLog.log_date.desc())
    opex_stmt = select(OperatingExpense).order_by(OperatingExpense.expense_date.desc())

    if start_date:
        rent_stmt = rent_stmt.where(TenantRentLog.log_date >= start_date)
        grid_stmt = grid_stmt.where(GridMeterLog.log_date >= start_date)
        opex_stmt = opex_stmt.where(OperatingExpense.expense_date >= start_date)
    if end_date:
        rent_stmt = rent_stmt.where(TenantRentLog.log_date <= end_date)
        grid_stmt = grid_stmt.where(GridMeterLog.log_date <= end_date)
        opex_stmt = opex_stmt.where(OperatingExpense.expense_date <= end_date)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Record Type",
            "Date",
            "Category / Tenant",
            "Description / Name",
            "Period / Meter Reading",
            "Grid kWh",
            "Outage Minutes",
            "Amount (KES)",
            "M-Pesa Code",
            "Notes",
            "Logged By",
        ]
    )

    for r in db.scalars(rent_stmt).all():
        writer.writerow(
            [
                "TENANT_RENT",
                r.log_date.isoformat(),
                r.tenant_type,
                r.tenant_name,
                f"{r.period_type} ({r.period_start} to {r.period_end})",
                "",
                "",
                r.amount_kes,
                r.mpesa_code or "",
                r.notes or "",
                r.logged_by or "",
            ]
        )

    for g in db.scalars(grid_stmt).all():
        writer.writerow(
            [
                "GRID_KPLC",
                g.log_date.isoformat(),
                "KPLC_METER",
                f"Tariff {g.tariff_used_kes_per_kwh} KES/kWh",
                f"{g.opening_meter_kwh} -> {g.closing_meter_kwh}",
                g.grid_kwh_consumed,
                g.outage_minutes,
                g.kplc_cost_kes,
                "",
                g.outage_notes or "",
                g.logged_by or "",
            ]
        )

    for o in db.scalars(opex_stmt).all():
        writer.writerow(
            [
                "OPEX",
                o.expense_date.isoformat(),
                o.category,
                o.description,
                "RECURRING" if o.is_recurring_monthly else "ONE_OFF",
                "",
                "",
                o.amount_kes,
                o.mpesa_code or "",
                o.notes or "",
                o.logged_by or "",
            ]
        )

    return buf.getvalue()


def export_unit_economics_csv(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> str:
    dash = build_dashboard(db, start_date=start_date, end_date=end_date)
    k = dash.kpis
    buf = io.StringIO()
    writer = csv.writer(buf)

    writer.writerow(["VoltBay Pilot #1 — Investor Unit Economics Export"])
    writer.writerow(["Station", dash.station.station_name, dash.station.station_code])
    writer.writerow(["Period", f"{dash.start_date} to {dash.end_date}", f"{dash.days_in_period} days"])
    writer.writerow(["FX Rate (KES/USD)", dash.station.kes_per_usd])
    writer.writerow(["KPLC Tariff (KES/kWh)", dash.station.kplc_tariff_kes_per_kwh])
    writer.writerow([])

    writer.writerow(["SUMMARY KPI", "VALUE", "USD EQUIVALENT / NOTE"])
    writer.writerow(["Completed Sessions", k.total_sessions, f"{k.sessions_per_day} / day"])
    writer.writerow(["Avg Dwell Time (min)", k.avg_dwell_minutes, f"Median: {k.median_dwell_minutes} min"])
    writer.writerow(["Total kWh Sold", k.total_kwh_sold, f"{k.kwh_sold_per_day} kWh/day"])
    writer.writerow(["Charging Revenue (KES)", k.charging_revenue_kes, f"USD {k.charging_revenue_usd}"])
    writer.writerow(["Revenue per Bay (KES)", k.revenue_per_bay_kes, f"USD {k.revenue_per_bay_usd} ({dash.station.num_bays} bays)"])
    writer.writerow(["M-Pesa Reconciliation %", f"{k.mpesa_reconciliation_pct}%", f"{k.mpesa_reconciled_count}/{k.total_sessions - k.mpesa_waived_count} reconciled"])
    writer.writerow(["KPLC Energy Cost (KES)", k.energy_cost_kes, f"USD {k.energy_cost_usd} (Source: {k.energy_cost_source})"])
    writer.writerow(["Energy Margin (KES)", k.energy_margin_kes, f"USD {k.energy_margin_usd} ({k.energy_margin_pct}%)"])
    writer.writerow(["Energy Loss % (Grid vs Sub-meter)", k.energy_loss_pct if k.energy_loss_pct is not None else "N/A", ""])
    writer.writerow(["Mini-Economy Attach Rate %", f"{k.mini_economy_attach_rate_pct}%", f"{k.mini_economy_attach_count} sessions"])
    writer.writerow(["Tenant Rent Collected (KES)", k.tenant_rent_total_kes, f"USD {k.tenant_rent_total_usd}"])
    writer.writerow(["Operating Expenses (KES)", k.total_opex_kes, f"USD {k.total_opex_usd}"])
    writer.writerow(["Net Operating Income (KES)", k.net_operating_income_kes, f"USD {k.net_operating_income_usd} ({k.net_margin_pct}%)"])
    writer.writerow(["Grid Uptime %", f"{k.grid_uptime_pct}%", f"{k.total_outage_minutes} min outage across {k.outage_count} events"])
    writer.writerow([])

    writer.writerow(["MONTHLY STATION P&L"])
    writer.writerow(
        [
            "Month",
            "Sessions",
            "kWh Sold",
            "Charging Revenue (KES)",
            "Tenant Rent (KES)",
            "Total Revenue (KES)",
            "Total Revenue (USD)",
            "KPLC Cost (KES)",
            "Energy Margin (KES)",
            "OpEx (KES)",
            "NOI (KES)",
            "NOI (USD)",
            "Net Margin %",
        ]
    )
    for row in dash.monthly_pnl:
        writer.writerow(
            [
                row.month,
                row.sessions,
                row.kwh_sold,
                row.charging_revenue_kes,
                row.tenant_rent_kes,
                row.total_revenue_kes,
                row.total_revenue_usd,
                row.kplc_cost_kes,
                row.energy_margin_kes,
                row.operating_expenses_kes,
                row.net_operating_income_kes,
                row.net_operating_income_usd,
                f"{row.margin_pct}%",
            ]
        )
    writer.writerow([])

    writer.writerow(["DAILY TIME SERIES"])
    writer.writerow(
        [
            "Date",
            "Sessions",
            "kWh Sold",
            "Charging Revenue (KES)",
            "Tenant Rent (KES)",
            "Grid kWh",
            "KPLC Cost (KES)",
            "Energy Margin (KES)",
            "OpEx (KES)",
            "Outage Minutes",
            "Attach Rate %",
        ]
    )
    for p in dash.daily_series:
        writer.writerow(
            [
                p.date,
                p.sessions,
                p.kwh_sold,
                p.charging_revenue_kes,
                p.tenant_rent_kes,
                p.grid_kwh,
                p.kplc_cost_kes,
                p.energy_margin_kes,
                p.opex_kes,
                p.outage_minutes,
                f"{p.attach_rate_pct}%",
            ]
        )

    return buf.getvalue()
