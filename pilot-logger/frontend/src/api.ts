import type {
  AppMode,
  BaySuggestion,
  ChargingSession,
  DashboardResponse,
  ExpenseCategory,
  GridMeterLog,
  OperatingExpense,
  RentPeriodType,
  RiderSuggestion,
  StationSettings,
  TenantRentLog,
  TenantType,
} from "./types";

const BASE = "/api/v1";
const MODE_STORAGE_KEY = "spark_pilot_mode";

let currentMode: AppMode = (() => {
  try {
    const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
    return stored === "playground" ? "playground" : "live";
  } catch {
    return "live";
  }
})();

export function getAppMode(): AppMode {
  return currentMode;
}

export function setAppMode(mode: AppMode): void {
  currentMode = mode;
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-App-Mode": currentMode,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const api = {
  getMe: () => request<{ actor: string; auth_mode: string; mode: AppMode }>("/me"),
  getSettings: () => request<StationSettings>("/settings"),
  updateSettings: (payload: Partial<StationSettings>) =>
    request<StationSettings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getBaySuggestions: () => request<BaySuggestion[]>("/sessions/bay-suggestions"),
  lookupRiders: (q: string) => request<RiderSuggestion[]>(`/riders/lookup${qs({ q })}`),

  listSessions: (params?: {
    status?: string;
    payment_status?: string;
    start_date?: string;
    end_date?: string;
    q?: string;
    limit?: number;
  }) => request<ChargingSession[]>(`/sessions${qs(params ?? {})}`),

  checkIn: (payload: {
    rider_phone: string;
    rider_name?: string | null;
    bike_model: string;
    battery_model: string;
    bay_number: number;
    started_at?: string;
    start_soc_pct?: number | null;
    initial_meter_kwh: number;
    notes?: string | null;
  }) =>
    request<ChargingSession>("/sessions/check-in", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  checkOut: (
    sessionId: number,
    payload: {
      ended_at?: string;
      final_meter_kwh: number;
      end_soc_pct?: number | null;
      mpesa_code?: string | null;
      amount_paid_kes?: number | null;
      payment_waived?: boolean;
      used_cafe: boolean;
      used_bike_repair: boolean;
      used_shower: boolean;
      used_phone_charge: boolean;
      notes?: string | null;
    }
  ) =>
    request<ChargingSession>(`/sessions/${sessionId}/check-out`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSession: (
    sessionId: number,
    payload: {
      mpesa_code?: string | null;
      amount_paid_kes?: number | null;
      payment_waived?: boolean;
      used_cafe?: boolean;
      used_bike_repair?: boolean;
      used_shower?: boolean;
      used_phone_charge?: boolean;
      notes?: string | null;
    }
  ) =>
    request<ChargingSession>(`/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  cancelSession: (sessionId: number) =>
    request<ChargingSession>(`/sessions/${sessionId}/cancel`, { method: "POST" }),

  listTenantRent: (params?: { start_date?: string; end_date?: string; tenant_type?: string }) =>
    request<TenantRentLog[]>(`/tenant-rent${qs(params ?? {})}`),

  createTenantRent: (payload: {
    log_date: string;
    tenant_type: TenantType;
    tenant_name: string;
    period_type: RentPeriodType;
    period_start?: string;
    period_end?: string;
    amount_kes: number;
    mpesa_code?: string | null;
    notes?: string | null;
  }) =>
    request<TenantRentLog>("/tenant-rent", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteTenantRent: (id: number) =>
    request<void>(`/tenant-rent/${id}`, { method: "DELETE" }),

  listGridLogs: (params?: { start_date?: string; end_date?: string }) =>
    request<GridMeterLog[]>(`/grid-logs${qs(params ?? {})}`),

  upsertGridLog: (payload: {
    log_date: string;
    opening_meter_kwh: number;
    closing_meter_kwh: number;
    tariff_used_kes_per_kwh?: number | null;
    kplc_cost_kes_override?: number | null;
    outage_minutes: number;
    outage_count: number;
    outage_notes?: string | null;
  }) =>
    request<GridMeterLog>("/grid-logs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteGridLog: (id: number) =>
    request<void>(`/grid-logs/${id}`, { method: "DELETE" }),

  listExpenses: (params?: { start_date?: string; end_date?: string; category?: string }) =>
    request<OperatingExpense[]>(`/expenses${qs(params ?? {})}`),

  createExpense: (payload: {
    expense_date: string;
    category: ExpenseCategory;
    description: string;
    amount_kes: number;
    mpesa_code?: string | null;
    is_recurring_monthly: boolean;
    notes?: string | null;
  }) =>
    request<OperatingExpense>("/expenses", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteExpense: (id: number) =>
    request<void>(`/expenses/${id}`, { method: "DELETE" }),

  getDashboard: (params?: { start_date?: string; end_date?: string }) =>
    request<DashboardResponse>(`/analytics/dashboard${qs(params ?? {})}`),

  seedDemo: (force = false) =>
    request<{ seeded: boolean; reason?: string; sessions_created?: number }>(
      `/admin/seed-demo${qs({ force })}`,
      { method: "POST" }
    ),

  resetPlayground: () =>
    request<{ seeded: boolean; sessions_created?: number }>("/playground/reset", {
      method: "POST",
    }),

  exportUrl: (type: "sessions" | "daily-logs" | "unit-economics", start?: string, end?: string) =>
    `${BASE}/export/${type}.csv${qs({
      start_date: start,
      end_date: end,
      mode: currentMode === "playground" ? "playground" : undefined,
    })}`,
};
