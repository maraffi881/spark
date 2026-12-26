from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class StationSettings(Base):
    __tablename__ = "station_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    station_name: Mapped[str] = mapped_column(
        String(160), nullable=False, default="SPARK Pilot #1 — Nairobi Vocational School"
    )
    station_code: Mapped[str] = mapped_column(
        String(64), nullable=False, default="SPARK-KE-NBO-001"
    )
    num_bays: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    kes_per_usd: Mapped[float] = mapped_column(Float, nullable=False, default=129.0)
    kplc_tariff_kes_per_kwh: Mapped[float] = mapped_column(Float, nullable=False, default=24.5)
    default_charge_rate_kes_per_kwh: Mapped[float] = mapped_column(
        Float, nullable=False, default=40.0
    )
    default_cafe_rent_kes: Mapped[float] = mapped_column(Float, nullable=False, default=500.0)
    default_mechanic_rent_kes: Mapped[float] = mapped_column(Float, nullable=False, default=600.0)
    default_shower_rent_kes: Mapped[float] = mapped_column(Float, nullable=False, default=350.0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint("id = 1", name="ck_station_settings_singleton"),
        CheckConstraint("num_bays >= 1 AND num_bays <= 50", name="ck_station_settings_bays"),
        CheckConstraint("kes_per_usd > 0", name="ck_station_settings_fx"),
        CheckConstraint("kplc_tariff_kes_per_kwh >= 0", name="ck_station_settings_tariff"),
        CheckConstraint(
            "default_charge_rate_kes_per_kwh >= 0", name="ck_station_settings_charge_rate"
        ),
    )


class ChargingSession(Base):
    __tablename__ = "charging_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Rider & vehicle details
    rider_phone: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    rider_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    bike_model: Mapped[str] = mapped_column(String(80), nullable=False)
    battery_model: Mapped[str] = mapped_column(String(80), nullable=False)
    bay_number: Mapped[int] = mapped_column(Integer, nullable=False, index=True)

    # Lifecycle status: ACTIVE | COMPLETED | CANCELLED
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE", index=True)

    # Timing & SoC
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    start_soc_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    end_soc_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    # Meter readings & calculated metrics
    initial_meter_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    final_meter_kwh: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    kwh_delivered: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    dwell_minutes: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    # M-Pesa reconciliation
    mpesa_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    amount_paid_kes: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    payment_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="PENDING", index=True
    )  # PENDING | PAID | UNRECONCILED | WAIVED

    # Mini-economy wait-time services
    used_cafe: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    used_bike_repair: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    used_shower: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    used_phone_charge: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    checked_in_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    checked_out_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint("bay_number >= 1", name="ck_session_bay_positive"),
        CheckConstraint("initial_meter_kwh >= 0", name="ck_session_init_meter_nonneg"),
        CheckConstraint(
            "final_meter_kwh IS NULL OR final_meter_kwh >= initial_meter_kwh",
            name="ck_session_final_meter_gte_init",
        ),
        CheckConstraint(
            "start_soc_pct IS NULL OR (start_soc_pct >= 0 AND start_soc_pct <= 100)",
            name="ck_session_start_soc_range",
        ),
        CheckConstraint(
            "end_soc_pct IS NULL OR (end_soc_pct >= 0 AND end_soc_pct <= 100)",
            name="ck_session_end_soc_range",
        ),
        CheckConstraint(
            "amount_paid_kes IS NULL OR amount_paid_kes >= 0",
            name="ck_session_amount_nonneg",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'COMPLETED', 'CANCELLED')",
            name="ck_session_status_valid",
        ),
        CheckConstraint(
            "payment_status IN ('PENDING', 'PAID', 'UNRECONCILED', 'WAIVED')",
            name="ck_session_payment_status_valid",
        ),
        UniqueConstraint("mpesa_code", name="uq_session_mpesa_code"),
        Index("ix_session_status_started", "status", "started_at"),
    )


class TenantRentLog(Base):
    __tablename__ = "tenant_rent_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    log_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    tenant_type: Mapped[str] = mapped_column(
        String(24), nullable=False, index=True
    )  # CAFE | MECHANIC | SHOWER | OTHER
    tenant_name: Mapped[str] = mapped_column(String(120), nullable=False)
    period_type: Mapped[str] = mapped_column(
        String(16), nullable=False, default="DAILY"
    )  # DAILY | WEEKLY | MONTHLY
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    amount_kes: Mapped[float] = mapped_column(Float, nullable=False)
    mpesa_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logged_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "tenant_type IN ('CAFE', 'MECHANIC', 'SHOWER', 'OTHER')",
            name="ck_tenant_type_valid",
        ),
        CheckConstraint(
            "period_type IN ('DAILY', 'WEEKLY', 'MONTHLY')",
            name="ck_tenant_period_valid",
        ),
        CheckConstraint("amount_kes > 0", name="ck_tenant_amount_positive"),
        CheckConstraint("period_end >= period_start", name="ck_tenant_period_order"),
    )


class GridMeterLog(Base):
    __tablename__ = "grid_meter_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    log_date: Mapped[date] = mapped_column(Date, nullable=False, unique=True, index=True)
    opening_meter_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    closing_meter_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    grid_kwh_consumed: Mapped[float] = mapped_column(Float, nullable=False)
    tariff_used_kes_per_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    kplc_cost_kes: Mapped[float] = mapped_column(Float, nullable=False)
    cost_is_override: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    outage_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    outage_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    outage_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logged_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint("opening_meter_kwh >= 0", name="ck_grid_opening_nonneg"),
        CheckConstraint(
            "closing_meter_kwh >= opening_meter_kwh", name="ck_grid_closing_gte_opening"
        ),
        CheckConstraint("grid_kwh_consumed >= 0", name="ck_grid_consumed_nonneg"),
        CheckConstraint("kplc_cost_kes >= 0", name="ck_grid_cost_nonneg"),
        CheckConstraint("outage_minutes >= 0", name="ck_grid_outage_min_nonneg"),
        CheckConstraint("outage_count >= 0", name="ck_grid_outage_cnt_nonneg"),
    )


class OperatingExpense(Base):
    __tablename__ = "operating_expenses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    expense_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    amount_kes: Mapped[float] = mapped_column(Float, nullable=False)
    mpesa_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    is_recurring_monthly: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logged_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "category IN ('ATTENDANT_WAGES', 'SITE_RENT', 'SECURITY', 'INTERNET', "
            "'MAINTENANCE', 'CLEANING_WATER', 'GENERATOR_BACKUP', 'CONSUMABLES', 'OTHER')",
            name="ck_opex_category_valid",
        ),
        CheckConstraint("amount_kes > 0", name="ck_opex_amount_positive"),
    )
