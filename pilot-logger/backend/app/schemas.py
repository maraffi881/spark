from datetime import date, datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


SessionStatus = Literal["ACTIVE", "COMPLETED", "CANCELLED"]
PaymentStatus = Literal["PENDING", "PAID", "UNRECONCILED", "WAIVED"]
TenantType = Literal["CAFE", "MECHANIC", "SHOWER", "OTHER"]
RentPeriodType = Literal["DAILY", "WEEKLY", "MONTHLY"]
ExpenseCategory = Literal[
    "ATTENDANT_WAGES",
    "SITE_RENT",
    "SECURITY",
    "INTERNET",
    "MAINTENANCE",
    "CLEANING_WATER",
    "GENERATOR_BACKUP",
    "CONSUMABLES",
    "OTHER",
]


def _normalize_optional_code(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip().upper().replace(" ", "")
    return cleaned or None


def _normalize_phone(value: str) -> str:
    cleaned = value.strip().replace(" ", "").replace("-", "")
    if cleaned.startswith("0") and len(cleaned) == 10:
        return "+254" + cleaned[1:]
    if cleaned.startswith("254") and len(cleaned) == 12:
        return "+" + cleaned
    return cleaned


# --- Station Settings ---


class StationSettingsRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    station_name: str
    station_code: str
    num_bays: int
    kes_per_usd: float
    kplc_tariff_kes_per_kwh: float
    default_charge_rate_kes_per_kwh: float
    default_cafe_rent_kes: float
    default_mechanic_rent_kes: float
    default_shower_rent_kes: float
    updated_at: datetime


class StationSettingsUpdate(BaseModel):
    station_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    station_code: Optional[str] = Field(default=None, min_length=2, max_length=64)
    num_bays: Optional[int] = Field(default=None, ge=1, le=50)
    kes_per_usd: Optional[float] = Field(default=None, gt=0, le=1000)
    kplc_tariff_kes_per_kwh: Optional[float] = Field(default=None, ge=0, le=500)
    default_charge_rate_kes_per_kwh: Optional[float] = Field(default=None, ge=0, le=1000)
    default_cafe_rent_kes: Optional[float] = Field(default=None, ge=0)
    default_mechanic_rent_kes: Optional[float] = Field(default=None, ge=0)
    default_shower_rent_kes: Optional[float] = Field(default=None, ge=0)


# --- Charging Sessions ---


class SessionCheckIn(BaseModel):
    rider_phone: str = Field(..., min_length=6, max_length=32)
    rider_name: Optional[str] = Field(default=None, max_length=120)
    bike_model: str = Field(..., min_length=1, max_length=80)
    battery_model: str = Field(..., min_length=1, max_length=80)
    bay_number: int = Field(..., ge=1, le=50)
    started_at: Optional[datetime] = None
    start_soc_pct: Optional[float] = Field(default=None, ge=0, le=100)
    initial_meter_kwh: float = Field(..., ge=0)
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("rider_phone")
    @classmethod
    def clean_phone(cls, v: str) -> str:
        return _normalize_phone(v)

    @field_validator("rider_name", "notes")
    @classmethod
    def strip_optional(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class SessionCheckOut(BaseModel):
    ended_at: Optional[datetime] = None
    final_meter_kwh: float = Field(..., ge=0)
    end_soc_pct: Optional[float] = Field(default=None, ge=0, le=100)
    mpesa_code: Optional[str] = Field(default=None, max_length=40)
    amount_paid_kes: Optional[float] = Field(default=None, ge=0)
    payment_waived: bool = False
    used_cafe: bool = False
    used_bike_repair: bool = False
    used_shower: bool = False
    used_phone_charge: bool = False
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("mpesa_code")
    @classmethod
    def clean_mpesa(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_code(v)


class SessionReconcileUpdate(BaseModel):
    mpesa_code: Optional[str] = Field(default=None, max_length=40)
    amount_paid_kes: Optional[float] = Field(default=None, ge=0)
    payment_waived: Optional[bool] = None
    used_cafe: Optional[bool] = None
    used_bike_repair: Optional[bool] = None
    used_shower: Optional[bool] = None
    used_phone_charge: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("mpesa_code")
    @classmethod
    def clean_mpesa(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_code(v)


class SessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    rider_phone: str
    rider_name: Optional[str]
    bike_model: str
    battery_model: str
    bay_number: int
    status: SessionStatus
    started_at: datetime
    ended_at: Optional[datetime]
    start_soc_pct: Optional[float]
    end_soc_pct: Optional[float]
    initial_meter_kwh: float
    final_meter_kwh: Optional[float]
    kwh_delivered: Optional[float]
    dwell_minutes: Optional[float]
    mpesa_code: Optional[str]
    amount_paid_kes: Optional[float]
    payment_status: PaymentStatus
    used_cafe: bool
    used_bike_repair: bool
    used_shower: bool
    used_phone_charge: bool
    notes: Optional[str]
    checked_in_by: Optional[str]
    checked_out_by: Optional[str]
    created_at: datetime
    updated_at: datetime


class BaySuggestion(BaseModel):
    bay_number: int
    is_occupied: bool
    active_session_id: Optional[int] = None
    last_meter_kwh: float = 0.0
    last_rider_name: Optional[str] = None
    last_checked_out_at: Optional[datetime] = None


class RiderSuggestion(BaseModel):
    rider_phone: str
    rider_name: Optional[str]
    bike_model: str
    battery_model: str
    visit_count: int
    last_visit_at: datetime


# --- Daily Tenant Rent Logs ---


class TenantRentCreate(BaseModel):
    log_date: date
    tenant_type: TenantType
    tenant_name: str = Field(..., min_length=1, max_length=120)
    period_type: RentPeriodType = "DAILY"
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    amount_kes: float = Field(..., gt=0)
    mpesa_code: Optional[str] = Field(default=None, max_length=40)
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("mpesa_code")
    @classmethod
    def clean_mpesa(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_code(v)


class TenantRentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    log_date: date
    tenant_type: TenantType
    tenant_name: str
    period_type: RentPeriodType
    period_start: date
    period_end: date
    amount_kes: float
    mpesa_code: Optional[str]
    notes: Optional[str]
    logged_by: Optional[str]
    created_at: datetime


# --- Grid / KPLC Meter Logs ---


class GridMeterCreate(BaseModel):
    log_date: date
    opening_meter_kwh: float = Field(..., ge=0)
    closing_meter_kwh: float = Field(..., ge=0)
    tariff_used_kes_per_kwh: Optional[float] = Field(default=None, ge=0)
    kplc_cost_kes_override: Optional[float] = Field(default=None, ge=0)
    outage_minutes: int = Field(default=0, ge=0, le=1440)
    outage_count: int = Field(default=0, ge=0, le=100)
    outage_notes: Optional[str] = Field(default=None, max_length=1000)


class GridMeterRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    log_date: date
    opening_meter_kwh: float
    closing_meter_kwh: float
    grid_kwh_consumed: float
    tariff_used_kes_per_kwh: float
    kplc_cost_kes: float
    cost_is_override: bool
    outage_minutes: int
    outage_count: int
    outage_notes: Optional[str]
    logged_by: Optional[str]
    created_at: datetime
    updated_at: datetime


# --- Operating Expenses ---


class OperatingExpenseCreate(BaseModel):
    expense_date: date
    category: ExpenseCategory
    description: str = Field(..., min_length=1, max_length=200)
    amount_kes: float = Field(..., gt=0)
    mpesa_code: Optional[str] = Field(default=None, max_length=40)
    is_recurring_monthly: bool = False
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("mpesa_code")
    @classmethod
    def clean_mpesa(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_code(v)


class OperatingExpenseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    expense_date: date
    category: ExpenseCategory
    description: str
    amount_kes: float
    mpesa_code: Optional[str]
    is_recurring_monthly: bool
    notes: Optional[str]
    logged_by: Optional[str]
    created_at: datetime


# --- Dashboard Analytics ---


class ServiceAttachItem(BaseModel):
    key: str
    label: str
    count: int
    attach_rate_pct: float


class DailyMetricPoint(BaseModel):
    date: str
    sessions: int
    kwh_sold: float
    charging_revenue_kes: float
    tenant_rent_kes: float
    grid_kwh: float
    kplc_cost_kes: float
    energy_margin_kes: float
    opex_kes: float
    outage_minutes: int
    attach_rate_pct: float


class DwellByHourPoint(BaseModel):
    hour: int
    label: str
    session_count: int
    avg_dwell_minutes: float
    avg_kwh: float


class BayUtilizationPoint(BaseModel):
    bay_number: int
    sessions: int
    kwh_sold: float
    revenue_kes: float
    revenue_usd: float
    avg_dwell_minutes: float


class MonthlyPnLRow(BaseModel):
    month: str
    sessions: int
    kwh_sold: float
    charging_revenue_kes: float
    tenant_rent_kes: float
    total_revenue_kes: float
    total_revenue_usd: float
    kplc_cost_kes: float
    energy_margin_kes: float
    operating_expenses_kes: float
    net_operating_income_kes: float
    net_operating_income_usd: float
    margin_pct: float


class BreakdownItem(BaseModel):
    key: str
    label: str
    amount_kes: float
    amount_usd: float
    share_pct: float


class DashboardKPIs(BaseModel):
    total_sessions: int
    active_sessions: int
    sessions_per_day: float
    avg_dwell_minutes: float
    median_dwell_minutes: float
    total_kwh_sold: float
    kwh_sold_per_day: float
    avg_kwh_per_session: float
    charging_revenue_kes: float
    charging_revenue_usd: float
    revenue_per_bay_kes: float
    revenue_per_bay_usd: float
    revenue_per_bay_per_day_kes: float
    effective_kes_per_kwh: float
    mpesa_reconciled_count: int
    mpesa_unreconciled_count: int
    mpesa_waived_count: int
    mpesa_reconciliation_pct: float
    unreconciled_amount_kes: float
    grid_kwh_total: float
    energy_cost_kes: float
    energy_cost_usd: float
    energy_cost_source: Literal["GRID_METER", "ESTIMATED_TARIFF", "HYBRID"]
    energy_loss_pct: Optional[float]
    energy_margin_kes: float
    energy_margin_usd: float
    energy_margin_pct: float
    mini_economy_attach_count: int
    mini_economy_attach_rate_pct: float
    tenant_rent_total_kes: float
    tenant_rent_total_usd: float
    total_revenue_kes: float
    total_revenue_usd: float
    total_opex_kes: float
    total_opex_usd: float
    net_operating_income_kes: float
    net_operating_income_usd: float
    net_margin_pct: float
    total_outage_minutes: int
    outage_count: int
    grid_uptime_pct: float


class DashboardResponse(BaseModel):
    station: StationSettingsRead
    start_date: date
    end_date: date
    days_in_period: int
    kpis: DashboardKPIs
    service_attach_breakdown: List[ServiceAttachItem]
    daily_series: List[DailyMetricPoint]
    dwell_by_hour: List[DwellByHourPoint]
    bay_utilization: List[BayUtilizationPoint]
    monthly_pnl: List[MonthlyPnLRow]
    expense_breakdown: List[BreakdownItem]
    tenant_rent_breakdown: List[BreakdownItem]
    bike_model_mix: Dict[str, int]
