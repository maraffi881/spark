from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import (
    AppMode,
    PlaygroundSessionLocal,
    SessionLocal,
    get_app_mode,
    get_db,
    get_playground_db,
    init_db,
    playground_engine,
)
from app.models import (
    ChargingSession,
    GridMeterLog,
    OperatingExpense,
    TenantRentLog,
)
from app.schemas import (
    BaySuggestion,
    DashboardResponse,
    GridMeterCreate,
    GridMeterRead,
    OperatingExpenseCreate,
    OperatingExpenseRead,
    RiderSuggestion,
    SessionCheckIn,
    SessionCheckOut,
    SessionRead,
    SessionReconcileUpdate,
    StationSettingsRead,
    StationSettingsUpdate,
    TenantRentCreate,
    TenantRentRead,
)
from app.seed import seed_demo_data
from app.services.analytics import (
    build_dashboard,
    eat_day_bounds_utc,
    get_or_create_settings,
)
from app.services.auth import get_current_actor
from app.services.csv_export import (
    export_daily_logs_csv,
    export_sessions_csv,
    export_unit_economics_csv,
)

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        get_or_create_settings(db)
        if settings.auto_seed_demo_data:
            seed_demo_data(db, force=False)

    init_db(playground_engine)
    with PlaygroundSessionLocal() as playground_db:
        seed_demo_data(playground_db, force=False, is_playground=True)
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Standalone Pilot #1 Session & Unit Economics Logger for VoltBay Nairobi.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _ensure_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _compute_payment_status(
    mpesa_code: Optional[str],
    amount_paid_kes: Optional[float],
    waived: bool,
) -> str:
    if waived:
        return "WAIVED"
    if mpesa_code and amount_paid_kes is not None and amount_paid_kes > 0:
        return "PAID"
    return "UNRECONCILED"


# --- Health & Meta ---


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(select(func.count(ChargingSession.id)))
    return {
        "status": "ok",
        "service": settings.app_name,
        "auth_mode": settings.auth_mode,
        "database_dialect": db.bind.dialect.name if db.bind else "unknown",
    }


@app.get("/api/v1/me")
def get_me(
    actor: str = Depends(get_current_actor),
    mode: AppMode = Depends(get_app_mode),
):
    return {"actor": actor, "auth_mode": settings.auth_mode, "mode": mode}


# --- Station Settings ---


@app.get("/api/v1/settings", response_model=StationSettingsRead)
def read_settings(
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    return get_or_create_settings(db)


@app.patch("/api/v1/settings", response_model=StationSettingsRead)
def update_settings(
    payload: StationSettingsUpdate,
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    row = get_or_create_settings(db)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(row, k, v)
    db.commit()
    db.refresh(row)
    return row


# --- Fast Lookup Helpers (Attendant UX) ---


@app.get("/api/v1/sessions/bay-suggestions", response_model=List[BaySuggestion])
def get_bay_suggestions(
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    station = get_or_create_settings(db)
    active_by_bay = {
        s.bay_number: s
        for s in db.scalars(
            select(ChargingSession).where(ChargingSession.status == "ACTIVE")
        ).all()
    }
    suggestions: List[BaySuggestion] = []
    for bay in range(1, station.num_bays + 1):
        active = active_by_bay.get(bay)
        last_done = db.scalar(
            select(ChargingSession)
            .where(
                ChargingSession.bay_number == bay,
                ChargingSession.status == "COMPLETED",
                ChargingSession.final_meter_kwh.is_not(None),
            )
            .order_by(desc(ChargingSession.ended_at), desc(ChargingSession.id))
            .limit(1)
        )
        suggestions.append(
            BaySuggestion(
                bay_number=bay,
                is_occupied=active is not None,
                active_session_id=active.id if active else None,
                last_meter_kwh=(
                    active.initial_meter_kwh
                    if active
                    else (last_done.final_meter_kwh if last_done and last_done.final_meter_kwh is not None else 0.0)
                ),
                last_rider_name=active.rider_name if active else (last_done.rider_name if last_done else None),
                last_checked_out_at=last_done.ended_at if last_done else None,
            )
        )
    return suggestions


@app.get("/api/v1/riders/lookup", response_model=List[RiderSuggestion])
def lookup_riders(
    q: str = Query(..., min_length=2, max_length=40),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    term = f"%{q.strip()}%"
    rows = list(
        db.scalars(
            select(ChargingSession)
            .where(
                (ChargingSession.rider_phone.ilike(term))
                | (ChargingSession.rider_name.ilike(term))
            )
            .order_by(desc(ChargingSession.started_at))
            .limit(50)
        ).all()
    )
    grouped = {}
    for s in rows:
        entry = grouped.get(s.rider_phone)
        if entry is None:
            grouped[s.rider_phone] = RiderSuggestion(
                rider_phone=s.rider_phone,
                rider_name=s.rider_name,
                bike_model=s.bike_model,
                battery_model=s.battery_model,
                visit_count=1,
                last_visit_at=s.started_at,
            )
        else:
            entry.visit_count += 1
            if not entry.rider_name and s.rider_name:
                entry.rider_name = s.rider_name
    return list(grouped.values())[:8]


# --- Charging Sessions (Check-In / Check-Out / Reconciliation) ---


@app.get("/api/v1/sessions", response_model=List[SessionRead])
def list_sessions(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    payment_status: Optional[str] = Query(default=None),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    q: Optional[str] = Query(default=None, max_length=80),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    stmt = select(ChargingSession).order_by(desc(ChargingSession.started_at), desc(ChargingSession.id))
    if status_filter:
        stmt = stmt.where(ChargingSession.status == status_filter.upper())
    if payment_status:
        stmt = stmt.where(ChargingSession.payment_status == payment_status.upper())
    if start_date and end_date:
        q_start, q_end = eat_day_bounds_utc(start_date, end_date)
        stmt = stmt.where(ChargingSession.started_at >= q_start, ChargingSession.started_at <= q_end)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            (ChargingSession.rider_phone.ilike(like))
            | (ChargingSession.rider_name.ilike(like))
            | (ChargingSession.mpesa_code.ilike(like))
            | (ChargingSession.bike_model.ilike(like))
        )
    stmt = stmt.limit(limit)
    return list(db.scalars(stmt).all())


@app.post(
    "/api/v1/sessions/check-in",
    response_model=SessionRead,
    status_code=status.HTTP_201_CREATED,
)
def check_in_session(
    payload: SessionCheckIn,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    station = get_or_create_settings(db)
    if payload.bay_number > station.num_bays:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Bay {payload.bay_number} exceeds configured station capacity ({station.num_bays} bays).",
        )

    existing_active = db.scalar(
        select(ChargingSession).where(
            ChargingSession.bay_number == payload.bay_number,
            ChargingSession.status == "ACTIVE",
        )
    )
    if existing_active is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Bay {payload.bay_number} already has an active session (#{existing_active.id}). Check out or cancel it first.",
        )

    session_row = ChargingSession(
        rider_phone=payload.rider_phone,
        rider_name=payload.rider_name,
        bike_model=payload.bike_model.strip(),
        battery_model=payload.battery_model.strip(),
        bay_number=payload.bay_number,
        status="ACTIVE",
        started_at=_ensure_utc(payload.started_at),
        start_soc_pct=payload.start_soc_pct,
        initial_meter_kwh=round(payload.initial_meter_kwh, 3),
        payment_status="PENDING",
        notes=payload.notes,
        checked_in_by=actor,
    )
    db.add(session_row)
    db.commit()
    db.refresh(session_row)
    return session_row


@app.post("/api/v1/sessions/{session_id}/check-out", response_model=SessionRead)
def check_out_session(
    session_id: int,
    payload: SessionCheckOut,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    session_row = db.get(ChargingSession, session_id)
    if session_row is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session_row.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Session #{session_id} is already {session_row.status}.",
        )

    if payload.final_meter_kwh < session_row.initial_meter_kwh:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Final meter reading ({payload.final_meter_kwh} kWh) cannot be less than "
                f"initial reading ({session_row.initial_meter_kwh} kWh)."
            ),
        )

    started_utc = _ensure_utc(session_row.started_at)
    ended_utc = _ensure_utc(payload.ended_at)
    if ended_utc < started_utc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End time cannot be earlier than start time.",
        )

    kwh_delivered = round(payload.final_meter_kwh - session_row.initial_meter_kwh, 3)
    dwell_minutes = round((ended_utc - started_utc).total_seconds() / 60.0, 1)

    session_row.ended_at = ended_utc
    session_row.final_meter_kwh = round(payload.final_meter_kwh, 3)
    session_row.end_soc_pct = payload.end_soc_pct
    session_row.kwh_delivered = kwh_delivered
    session_row.dwell_minutes = dwell_minutes
    session_row.mpesa_code = payload.mpesa_code
    session_row.amount_paid_kes = (
        0.0
        if payload.payment_waived and payload.amount_paid_kes is None
        else payload.amount_paid_kes
    )
    session_row.payment_status = _compute_payment_status(
        payload.mpesa_code, session_row.amount_paid_kes, payload.payment_waived
    )
    session_row.used_cafe = payload.used_cafe
    session_row.used_bike_repair = payload.used_bike_repair
    session_row.used_shower = payload.used_shower
    session_row.used_phone_charge = payload.used_phone_charge
    if payload.notes is not None:
        session_row.notes = payload.notes.strip() or session_row.notes
    session_row.status = "COMPLETED"
    session_row.checked_out_by = actor

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"M-Pesa code '{payload.mpesa_code}' has already been logged on another session.",
        )
    db.refresh(session_row)
    return session_row


@app.patch("/api/v1/sessions/{session_id}", response_model=SessionRead)
def update_session_reconciliation(
    session_id: int,
    payload: SessionReconcileUpdate,
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    session_row = db.get(ChargingSession, session_id)
    if session_row is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    data = payload.model_dump(exclude_unset=True)
    waived = data.pop("payment_waived", session_row.payment_status == "WAIVED")
    for k, v in data.items():
        setattr(session_row, k, v)

    if session_row.status == "COMPLETED":
        session_row.payment_status = _compute_payment_status(
            session_row.mpesa_code, session_row.amount_paid_kes, bool(waived)
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"M-Pesa code '{payload.mpesa_code}' has already been logged on another session.",
        )
    db.refresh(session_row)
    return session_row


@app.post("/api/v1/sessions/{session_id}/cancel", response_model=SessionRead)
def cancel_session(
    session_id: int,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    session_row = db.get(ChargingSession, session_id)
    if session_row is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session_row.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only active sessions can be cancelled (current status: {session_row.status}).",
        )
    session_row.status = "CANCELLED"
    session_row.ended_at = datetime.now(timezone.utc)
    session_row.payment_status = "WAIVED"
    session_row.checked_out_by = actor
    db.commit()
    db.refresh(session_row)
    return session_row


# --- Daily Tenant Rent Logs ---


@app.get("/api/v1/tenant-rent", response_model=List[TenantRentRead])
def list_tenant_rent(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    tenant_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    stmt = select(TenantRentLog).order_by(desc(TenantRentLog.log_date), desc(TenantRentLog.id))
    if start_date:
        stmt = stmt.where(TenantRentLog.log_date >= start_date)
    if end_date:
        stmt = stmt.where(TenantRentLog.log_date <= end_date)
    if tenant_type:
        stmt = stmt.where(TenantRentLog.tenant_type == tenant_type.upper())
    return list(db.scalars(stmt).all())


@app.post(
    "/api/v1/tenant-rent",
    response_model=TenantRentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_tenant_rent(
    payload: TenantRentCreate,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    p_start = payload.period_start or payload.log_date
    if payload.period_end:
        p_end = payload.period_end
    elif payload.period_type == "WEEKLY":
        p_end = p_start + timedelta(days=6)
    elif payload.period_type == "MONTHLY":
        p_end = p_start + timedelta(days=29)
    else:
        p_end = p_start

    if p_end < p_start:
        raise HTTPException(
            status_code=400, detail="Period end date cannot be earlier than period start date."
        )

    row = TenantRentLog(
        log_date=payload.log_date,
        tenant_type=payload.tenant_type,
        tenant_name=payload.tenant_name.strip(),
        period_type=payload.period_type,
        period_start=p_start,
        period_end=p_end,
        amount_kes=round(payload.amount_kes, 2),
        mpesa_code=payload.mpesa_code,
        notes=payload.notes.strip() if payload.notes else None,
        logged_by=actor,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@app.delete("/api/v1/tenant-rent/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tenant_rent(
    log_id: int,
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    row = db.get(TenantRentLog, log_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Tenant rent log not found.")
    db.delete(row)
    db.commit()


# --- Grid / KPLC Meter Logs ---


@app.get("/api/v1/grid-logs", response_model=List[GridMeterRead])
def list_grid_logs(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    stmt = select(GridMeterLog).order_by(desc(GridMeterLog.log_date))
    if start_date:
        stmt = stmt.where(GridMeterLog.log_date >= start_date)
    if end_date:
        stmt = stmt.where(GridMeterLog.log_date <= end_date)
    return list(db.scalars(stmt).all())


@app.post("/api/v1/grid-logs", response_model=GridMeterRead, status_code=status.HTTP_201_CREATED)
def upsert_grid_log(
    payload: GridMeterCreate,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    if payload.closing_meter_kwh < payload.opening_meter_kwh:
        raise HTTPException(
            status_code=400,
            detail="Closing KPLC meter reading cannot be less than opening reading.",
        )

    station = get_or_create_settings(db)
    tariff = (
        payload.tariff_used_kes_per_kwh
        if payload.tariff_used_kes_per_kwh is not None
        else station.kplc_tariff_kes_per_kwh
    )
    consumed = round(payload.closing_meter_kwh - payload.opening_meter_kwh, 3)
    is_override = payload.kplc_cost_kes_override is not None
    cost = (
        round(payload.kplc_cost_kes_override, 2)
        if payload.kplc_cost_kes_override is not None
        else round(consumed * tariff, 2)
    )

    existing = db.scalar(select(GridMeterLog).where(GridMeterLog.log_date == payload.log_date))
    if existing is not None:
        existing.opening_meter_kwh = payload.opening_meter_kwh
        existing.closing_meter_kwh = payload.closing_meter_kwh
        existing.grid_kwh_consumed = consumed
        existing.tariff_used_kes_per_kwh = tariff
        existing.kplc_cost_kes = cost
        existing.cost_is_override = is_override
        existing.outage_minutes = payload.outage_minutes
        existing.outage_count = payload.outage_count
        existing.outage_notes = payload.outage_notes.strip() if payload.outage_notes else None
        existing.logged_by = actor
        row = existing
    else:
        row = GridMeterLog(
            log_date=payload.log_date,
            opening_meter_kwh=payload.opening_meter_kwh,
            closing_meter_kwh=payload.closing_meter_kwh,
            grid_kwh_consumed=consumed,
            tariff_used_kes_per_kwh=tariff,
            kplc_cost_kes=cost,
            cost_is_override=is_override,
            outage_minutes=payload.outage_minutes,
            outage_count=payload.outage_count,
            outage_notes=payload.outage_notes.strip() if payload.outage_notes else None,
            logged_by=actor,
        )
        db.add(row)

    db.commit()
    db.refresh(row)
    return row


@app.delete("/api/v1/grid-logs/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_grid_log(
    log_id: int,
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    row = db.get(GridMeterLog, log_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Grid meter log not found.")
    db.delete(row)
    db.commit()


# --- Operating Expenses ---


@app.get("/api/v1/expenses", response_model=List[OperatingExpenseRead])
def list_expenses(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    category: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    stmt = select(OperatingExpense).order_by(
        desc(OperatingExpense.expense_date), desc(OperatingExpense.id)
    )
    if start_date:
        stmt = stmt.where(OperatingExpense.expense_date >= start_date)
    if end_date:
        stmt = stmt.where(OperatingExpense.expense_date <= end_date)
    if category:
        stmt = stmt.where(OperatingExpense.category == category.upper())
    return list(db.scalars(stmt).all())


@app.post(
    "/api/v1/expenses",
    response_model=OperatingExpenseRead,
    status_code=status.HTTP_201_CREATED,
)
def create_expense(
    payload: OperatingExpenseCreate,
    db: Session = Depends(get_db),
    actor: str = Depends(get_current_actor),
):
    row = OperatingExpense(
        expense_date=payload.expense_date,
        category=payload.category,
        description=payload.description.strip(),
        amount_kes=round(payload.amount_kes, 2),
        mpesa_code=payload.mpesa_code,
        is_recurring_monthly=payload.is_recurring_monthly,
        notes=payload.notes.strip() if payload.notes else None,
        logged_by=actor,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@app.delete("/api/v1/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    row = db.get(OperatingExpense, expense_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Expense record not found.")
    db.delete(row)
    db.commit()


# --- Investor Dashboard Analytics ---


@app.get("/api/v1/analytics/dashboard", response_model=DashboardResponse)
def get_analytics_dashboard(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    _actor: str = Depends(get_current_actor),
):
    return build_dashboard(db, start_date=start_date, end_date=end_date)


# --- CSV Exports ---


@app.get("/api/v1/export/sessions.csv")
def download_sessions_csv(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
    _actor: str = Depends(get_current_actor),
):
    content = export_sessions_csv(db, start_date=start_date, end_date=end_date)
    prefix = "playground-" if mode == "playground" else ""
    filename = f"{prefix}spark-pilot-sessions-{start_date or 'all'}-to-{end_date or 'latest'}.csv"
    return StreamingResponse(
        iter([content]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/v1/export/daily-logs.csv")
def download_daily_logs_csv(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
    _actor: str = Depends(get_current_actor),
):
    content = export_daily_logs_csv(db, start_date=start_date, end_date=end_date)
    prefix = "playground-" if mode == "playground" else ""
    filename = f"{prefix}spark-pilot-daily-logs-{start_date or 'all'}-to-{end_date or 'latest'}.csv"
    return StreamingResponse(
        iter([content]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/v1/export/unit-economics.csv")
def download_unit_economics_csv(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
    _actor: str = Depends(get_current_actor),
):
    content = export_unit_economics_csv(db, start_date=start_date, end_date=end_date)
    prefix = "playground-" if mode == "playground" else ""
    filename = (
        f"{prefix}spark-pilot-unit-economics-{start_date or '30d'}-to-{end_date or 'latest'}.csv"
    )
    return StreamingResponse(
        iter([content]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Playground Sandbox Reset (strictly scoped to isolated playground DB) ---


@app.post("/api/v1/playground/reset")
def reset_playground(
    playground_db: Session = Depends(get_playground_db),
    _actor: str = Depends(get_current_actor),
):
    return seed_demo_data(playground_db, force=True, is_playground=True)


# --- Demo Seed Endpoint (non-production convenience) ---


@app.post("/api/v1/admin/seed-demo")
def trigger_demo_seed(
    force: bool = Query(default=False),
    db: Session = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
    _actor: str = Depends(get_current_actor),
):
    if settings.environment.lower() == "production" and force and mode != "playground":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Force reseeding is disabled in production mode.",
        )
    return seed_demo_data(db, force=force, is_playground=(mode == "playground"))


# --- Optional Single-Container Static SPA Serving ---
_static_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if _static_dist.is_dir():
    app.mount("/assets", StaticFiles(directory=_static_dist / "assets"), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found.")
        candidate = _static_dist / full_path
        if candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_static_dist / "index.html")
