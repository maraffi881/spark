export type AppMode = "live" | "playground";
export type SessionStatus = "ACTIVE" | "COMPLETED" | "CANCELLED";
export type PaymentStatus = "PENDING" | "PAID" | "UNRECONCILED" | "WAIVED";
export type TenantType = "CAFE" | "MECHANIC" | "SHOWER" | "OTHER";
export type RentPeriodType = "DAILY" | "WEEKLY" | "MONTHLY";
export type ExpenseCategory =
  | "ATTENDANT_WAGES"
  | "SITE_RENT"
  | "SECURITY"
  | "INTERNET"
  | "MAINTENANCE"
  | "CLEANING_WATER"
  | "GENERATOR_BACKUP"
  | "CONSUMABLES"
  | "OTHER";

export interface StationSettings {
  id: number;
  station_name: string;
  station_code: string;
  num_bays: number;
  kes_per_usd: number;
  kplc_tariff_kes_per_kwh: number;
  default_charge_rate_kes_per_kwh: number;
  default_cafe_rent_kes: number;
  default_mechanic_rent_kes: number;
  default_shower_rent_kes: number;
  updated_at: string;
}

export interface ChargingSession {
  id: number;
  rider_phone: string;
  rider_name: string | null;
  bike_model: string;
  battery_model: string;
  bay_number: number;
  status: SessionStatus;
  started_at: string;
  ended_at: string | null;
  start_soc_pct: number | null;
  end_soc_pct: number | null;
  initial_meter_kwh: number;
  final_meter_kwh: number | null;
  kwh_delivered: number | null;
  dwell_minutes: number | null;
  mpesa_code: string | null;
  amount_paid_kes: number | null;
  payment_status: PaymentStatus;
  used_cafe: boolean;
  used_bike_repair: boolean;
  used_shower: boolean;
  used_phone_charge: boolean;
  notes: string | null;
  checked_in_by: string | null;
  checked_out_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BaySuggestion {
  bay_number: number;
  is_occupied: boolean;
  active_session_id: number | null;
  last_meter_kwh: number;
  last_rider_name: string | null;
  last_checked_out_at: string | null;
}

export interface RiderSuggestion {
  rider_phone: string;
  rider_name: string | null;
  bike_model: string;
  battery_model: string;
  visit_count: number;
  last_visit_at: string;
}

export interface TenantRentLog {
  id: number;
  log_date: string;
  tenant_type: TenantType;
  tenant_name: string;
  period_type: RentPeriodType;
  period_start: string;
  period_end: string;
  amount_kes: number;
  mpesa_code: string | null;
  notes: string | null;
  logged_by: string | null;
  created_at: string;
}

export interface GridMeterLog {
  id: number;
  log_date: string;
  opening_meter_kwh: number;
  closing_meter_kwh: number;
  grid_kwh_consumed: number;
  tariff_used_kes_per_kwh: number;
  kplc_cost_kes: number;
  cost_is_override: boolean;
  outage_minutes: number;
  outage_count: number;
  outage_notes: string | null;
  logged_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OperatingExpense {
  id: number;
  expense_date: string;
  category: ExpenseCategory;
  description: string;
  amount_kes: number;
  mpesa_code: string | null;
  is_recurring_monthly: boolean;
  notes: string | null;
  logged_by: string | null;
  created_at: string;
}

export interface ServiceAttachItem {
  key: string;
  label: string;
  count: number;
  attach_rate_pct: number;
}

export interface DailyMetricPoint {
  date: string;
  sessions: number;
  kwh_sold: number;
  charging_revenue_kes: number;
  tenant_rent_kes: number;
  grid_kwh: number;
  kplc_cost_kes: number;
  energy_margin_kes: number;
  opex_kes: number;
  outage_minutes: number;
  attach_rate_pct: number;
}

export interface DwellByHourPoint {
  hour: number;
  label: string;
  session_count: number;
  avg_dwell_minutes: number;
  avg_kwh: number;
}

export interface BayUtilizationPoint {
  bay_number: number;
  sessions: number;
  kwh_sold: number;
  revenue_kes: number;
  revenue_usd: number;
  avg_dwell_minutes: number;
}

export interface MonthlyPnLRow {
  month: string;
  sessions: number;
  kwh_sold: number;
  charging_revenue_kes: number;
  tenant_rent_kes: number;
  total_revenue_kes: number;
  total_revenue_usd: number;
  kplc_cost_kes: number;
  energy_margin_kes: number;
  operating_expenses_kes: number;
  net_operating_income_kes: number;
  net_operating_income_usd: number;
  margin_pct: number;
}

export interface BreakdownItem {
  key: string;
  label: string;
  amount_kes: number;
  amount_usd: number;
  share_pct: number;
}

export interface DashboardKPIs {
  total_sessions: number;
  active_sessions: number;
  sessions_per_day: number;
  avg_dwell_minutes: number;
  median_dwell_minutes: number;
  total_kwh_sold: number;
  kwh_sold_per_day: number;
  avg_kwh_per_session: number;
  charging_revenue_kes: number;
  charging_revenue_usd: number;
  revenue_per_bay_kes: number;
  revenue_per_bay_usd: number;
  revenue_per_bay_per_day_kes: number;
  effective_kes_per_kwh: number;
  mpesa_reconciled_count: number;
  mpesa_unreconciled_count: number;
  mpesa_waived_count: number;
  mpesa_reconciliation_pct: number;
  unreconciled_amount_kes: number;
  grid_kwh_total: number;
  energy_cost_kes: number;
  energy_cost_usd: number;
  energy_cost_source: "GRID_METER" | "ESTIMATED_TARIFF" | "HYBRID";
  energy_loss_pct: number | null;
  energy_margin_kes: number;
  energy_margin_usd: number;
  energy_margin_pct: number;
  mini_economy_attach_count: number;
  mini_economy_attach_rate_pct: number;
  tenant_rent_total_kes: number;
  tenant_rent_total_usd: number;
  total_revenue_kes: number;
  total_revenue_usd: number;
  total_opex_kes: number;
  total_opex_usd: number;
  net_operating_income_kes: number;
  net_operating_income_usd: number;
  net_margin_pct: number;
  total_outage_minutes: number;
  outage_count: number;
  grid_uptime_pct: number;
}

export interface DashboardResponse {
  station: StationSettings;
  start_date: string;
  end_date: string;
  days_in_period: number;
  kpis: DashboardKPIs;
  service_attach_breakdown: ServiceAttachItem[];
  daily_series: DailyMetricPoint[];
  dwell_by_hour: DwellByHourPoint[];
  bay_utilization: BayUtilizationPoint[];
  monthly_pnl: MonthlyPnLRow[];
  expense_breakdown: BreakdownItem[];
  tenant_rent_breakdown: BreakdownItem[];
  bike_model_mix: Record<string, number>;
}
