import {
  AlertCircle,
  BatteryCharging,
  CheckCircle2,
  Clock,
  Coffee,
  Droplets,
  FlaskConical,
  LogOut,
  Plus,
  Search,
  Smartphone,
  Wrench,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Badge } from "../components/Badge";
import { Modal } from "../components/Modal";
import {
  BATTERY_MODELS,
  BIKE_MODELS,
  eatInputToUTCISO,
  elapsedMinutes,
  formatDuration,
  formatEATDateTime,
  formatEATTime,
  formatKES,
  formatNumber,
  nowEATInput,
} from "../lib/format";
import type {
  AppMode,
  BaySuggestion,
  ChargingSession,
  RiderSuggestion,
  StationSettings,
} from "../types";

export function AttendantDeskPage({
  mode,
  station,
  onDataChanged,
  onEnterPlayground,
}: {
  mode: AppMode;
  station: StationSettings | null;
  onDataChanged: (activeCount: number) => void;
  onEnterPlayground: () => void;
}) {
  const [bays, setBays] = useState<BaySuggestion[]>([]);
  const [sessions, setSessions] = useState<ChargingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Filters
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "UNRECONCILED" | "COMPLETED">("ALL");
  const [search, setSearch] = useState("");
  const [showAllRows, setShowAllRows] = useState(false);

  // Modals
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInBay, setCheckInBay] = useState<number>(1);
  const [checkoutTarget, setCheckoutTarget] = useState<ChargingSession | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<ChargingSession | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [bayData, sessionData] = await Promise.all([
        api.getBaySuggestions(),
        api.listSessions({ limit: 80 }),
      ]);
      setBays(bayData);
      setSessions(sessionData);
      const activeCount = sessionData.filter((s) => s.status === "ACTIVE").length;
      onDataChanged(activeCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load desk data");
    } finally {
      setLoading(false);
    }
  }, [onDataChanged]);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const activeByBay = useMemo(() => {
    const map = new Map<number, ChargingSession>();
    sessions.forEach((s) => {
      if (s.status === "ACTIVE") map.set(s.bay_number, s);
    });
    return map;
  }, [sessions]);

  const unreconciledCount = useMemo(
    () => sessions.filter((s) => s.status === "COMPLETED" && s.payment_status === "UNRECONCILED").length,
    [sessions]
  );

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (statusFilter === "ACTIVE" && s.status !== "ACTIVE") return false;
      if (statusFilter === "COMPLETED" && s.status !== "COMPLETED") return false;
      if (
        statusFilter === "UNRECONCILED" &&
        !(s.status === "COMPLETED" && s.payment_status === "UNRECONCILED")
      ) {
        return false;
      }
      if (q) {
        const hay = `${s.rider_phone} ${s.rider_name ?? ""} ${s.mpesa_code ?? ""} ${s.bike_model} bay ${s.bay_number}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, statusFilter, search]);

  function openCheckInForBay(bayNumber?: number) {
    const firstFree = bays.find((b) => !b.is_occupied)?.bay_number ?? 1;
    setCheckInBay(bayNumber ?? firstFree);
    setCheckInOpen(true);
  }

  return (
    <div className="space-y-6">
      {/* Header & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">
            Attendant Check-In / Check-Out
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-muted">
            Tap an available bay to check in a rider, or tap an active bay to log meter reading, M-Pesa &amp; wait-time services.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCheckInForBay()}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 active:scale-[0.99] transition cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          New Check-In
        </button>
      </div>

      {toast && (
        <div
          role="status"
          className="accent-emerald-soft flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="accent-rose-soft flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Clean Live Onboarding Banner (when Live DB is empty) */}
      {mode === "live" && !loading && !error && sessions.length === 0 && (
        <div className="themed-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl p-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-primary">
              Live station logs are ready — no sessions recorded yet
            </p>
            <p className="text-xs text-muted">
              Tap any bay below to log your first real rider, or open Playground Mode to explore 35 days of sample data and practice safely without affecting live records.
            </p>
          </div>
          <button
            type="button"
            onClick={onEnterPlayground}
            className="accent-violet-soft inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold hover:brightness-95 transition cursor-pointer shrink-0"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Try Playground Mode
          </button>
        </div>
      )}

      {/* Live Charging Bays Grid */}
      <section aria-label="Charging bays">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Live Charging Bays ({bays.filter((b) => b.is_occupied).length}/{bays.length} occupied)
          </h2>
          {unreconciledCount > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter("UNRECONCILED")}
              className="text-xs font-medium hover:underline cursor-pointer shrink-0"
              style={{ color: "var(--amber-text)" }}
            >
              {unreconciledCount} missing M-Pesa →
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="themed-card h-32 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {bays.map((bay) => {
              const active = activeByBay.get(bay.bay_number);
              if (active) {
                const mins = elapsedMinutes(active.started_at, nowMs);
                return (
                  <div
                    key={bay.bay_number}
                    className="flex flex-col justify-between rounded-xl border p-4"
                    style={{
                      backgroundColor: "var(--amber-card-bg)",
                      borderColor: "var(--amber-card-border)",
                      boxShadow: "var(--card-shadow)",
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="accent-amber-soft inline-flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-bold tabular-nums">
                            B{bay.bay_number}
                          </span>
                          <Badge tone="amber">
                            <BatteryCharging className="h-3 w-3" />
                            Charging · {formatDuration(mins)}
                          </Badge>
                        </div>
                        <span className="text-[11px] text-muted tabular-nums">
                          {formatEATTime(active.started_at)}
                        </span>
                      </div>

                      <p className="mt-2.5 text-sm font-semibold text-primary truncate">
                        {active.rider_name || active.rider_phone}
                      </p>
                      <p className="text-xs text-muted truncate">
                        {active.bike_model} · {active.battery_model}
                      </p>
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-muted tabular-nums">
                        <span>Start: {active.initial_meter_kwh.toFixed(2)} kWh</span>
                        {active.start_soc_pct !== null && (
                          <span>SoC: {active.start_soc_pct}%</span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setCheckoutTarget(active)}
                      className="mt-3.5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 text-sm font-semibold text-slate-950 hover:bg-amber-400 active:scale-[0.99] transition cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Check Out Bay {bay.bay_number}
                    </button>
                  </div>
                );
              }

              return (
                <button
                  key={bay.bay_number}
                  type="button"
                  onClick={() => openCheckInForBay(bay.bay_number)}
                  className="themed-card group flex flex-col justify-between rounded-xl p-4 text-left hover:border-emerald-500/60 active:scale-[0.99] transition cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-edge bg-surface-subtle text-xs font-bold text-secondary group-hover:border-emerald-500/40 tabular-nums transition-colors">
                        B{bay.bay_number}
                      </span>
                      <Badge tone="emerald">Available</Badge>
                    </div>
                    <p className="mt-3 text-xs text-muted tabular-nums">
                      Last meter:{" "}
                      <span className="font-semibold text-primary">
                        {bay.last_meter_kwh.toFixed(2)} kWh
                      </span>
                    </p>
                  </div>
                  <p
                    className="mt-4 text-xs font-semibold transition-colors"
                    style={{ color: "var(--emerald-text)" }}
                  >
                    + Tap to Check In Rider
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Sessions Log */}
      <section aria-label="Recent sessions" className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {(
              [
                ["ALL", "All"],
                ["ACTIVE", "Active"],
                ["UNRECONCILED", `Needs M-Pesa${unreconciledCount ? ` (${unreconciledCount})` : ""}`],
                ["COMPLETED", "Completed"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                  statusFilter === key
                    ? ""
                    : "border border-edge bg-surface text-muted hover:text-primary hover:bg-surface-hover"
                }`}
                style={
                  statusFilter === key
                    ? { backgroundColor: "var(--chip-active-bg)", color: "var(--chip-active-text)" }
                    : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-faint" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search phone, rider, M-Pesa..."
              aria-label="Search sessions"
              className="themed-input w-full rounded-lg pl-9 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="themed-card overflow-hidden rounded-xl">
          {filteredSessions.length === 0 ? (
            <div className="py-10 text-center text-sm text-faint">
              No sessions match your current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Bay / Time</th>
                    <th className="px-3.5 py-2.5 font-medium">Rider &amp; Bike</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Energy</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Dwell</th>
                    <th className="px-3.5 py-2.5 font-medium">M-Pesa / Amount</th>
                    <th className="px-3.5 py-2.5 font-medium">Wait-Time Services</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge-subtle">
                  {(showAllRows || search.trim() ? filteredSessions : filteredSessions.slice(0, 20)).map((s) => (
                    <tr key={s.id} className="hover:bg-surface-hover transition-colors">
                      <td className="px-3.5 py-3 whitespace-nowrap tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-primary">Bay {s.bay_number}</span>
                          {s.status === "ACTIVE" && <Badge tone="amber">Live</Badge>}
                          {s.status === "CANCELLED" && <Badge tone="slate">Cancelled</Badge>}
                        </div>
                        <p className="text-[11px] text-faint">{formatEATDateTime(s.started_at)}</p>
                      </td>

                      <td className="px-3.5 py-3 min-w-[150px]">
                        <p className="font-medium text-primary truncate">
                          {s.rider_name || s.rider_phone}
                        </p>
                        <p className="text-[11px] text-muted truncate">
                          {s.bike_model} · {s.battery_model}
                        </p>
                      </td>

                      <td className="px-3.5 py-3 text-right whitespace-nowrap tabular-nums">
                        {s.kwh_delivered !== null ? (
                          <>
                            <p className="font-semibold" style={{ color: "var(--sky-text)" }}>
                              {formatNumber(s.kwh_delivered, 2)} kWh
                            </p>
                            <p className="text-[10px] text-faint">
                              {s.initial_meter_kwh.toFixed(1)}→{s.final_meter_kwh?.toFixed(1)}
                            </p>
                          </>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>

                      <td className="px-3.5 py-3 text-right whitespace-nowrap tabular-nums text-secondary">
                        {s.dwell_minutes !== null ? formatDuration(s.dwell_minutes) : "—"}
                      </td>

                      <td className="px-3.5 py-3 whitespace-nowrap tabular-nums">
                        {s.status === "ACTIVE" ? (
                          <Badge tone="slate">Pending checkout</Badge>
                        ) : s.payment_status === "PAID" ? (
                          <div>
                            <p className="font-semibold" style={{ color: "var(--emerald-text)" }}>
                              {formatKES(s.amount_paid_kes)}
                            </p>
                            <p className="text-[10px] font-mono text-muted">{s.mpesa_code}</p>
                          </div>
                        ) : s.payment_status === "WAIVED" ? (
                          <Badge tone="slate">Waived</Badge>
                        ) : (
                          <div>
                            <Badge tone="rose">Missing M-Pesa</Badge>
                            {s.amount_paid_kes !== null && s.amount_paid_kes > 0 && (
                              <p className="mt-0.5 text-[10px]" style={{ color: "var(--amber-text)" }}>
                                {formatKES(s.amount_paid_kes)} logged
                              </p>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3">
                        <div className="flex flex-wrap gap-1">
                          {s.used_cafe && <Badge tone="sky">Café</Badge>}
                          {s.used_bike_repair && <Badge tone="amber">Repair</Badge>}
                          {s.used_shower && <Badge tone="emerald">Shower</Badge>}
                          {s.used_phone_charge && <Badge tone="slate">Phone</Badge>}
                          {!s.used_cafe &&
                            !s.used_bike_repair &&
                            !s.used_shower &&
                            !s.used_phone_charge && (
                              <span className="text-faint">—</span>
                            )}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        {s.status === "ACTIVE" ? (
                          <button
                            type="button"
                            onClick={() => setCheckoutTarget(s)}
                            className="accent-amber-soft rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold hover:brightness-95 transition cursor-pointer"
                          >
                            Check Out
                          </button>
                        ) : s.payment_status === "UNRECONCILED" ? (
                          <button
                            type="button"
                            onClick={() => setReconcileTarget(s)}
                            className="accent-emerald-soft rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold hover:brightness-95 transition cursor-pointer"
                          >
                            Add M-Pesa
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!search.trim() && filteredSessions.length > 20 && (
                <div className="border-t border-edge bg-surface-subtle/60 px-4 py-2.5 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllRows((prev) => !prev)}
                    className="text-xs font-semibold hover:underline cursor-pointer"
                    style={{ color: "var(--emerald-text)" }}
                  >
                    {showAllRows
                      ? "Show latest 20 sessions"
                      : `Show all ${filteredSessions.length} loaded sessions`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Check-In Modal */}
      <CheckInModal
        open={checkInOpen}
        defaultBay={checkInBay}
        bays={bays}
        onClose={() => setCheckInOpen(false)}
        onSuccess={(s) => {
          setCheckInOpen(false);
          setToast(`Checked in ${s.rider_name || s.rider_phone} on Bay ${s.bay_number}.`);
          void loadData();
        }}
      />

      {/* Check-Out Modal */}
      <CheckOutModal
        session={checkoutTarget}
        station={station}
        onClose={() => setCheckoutTarget(null)}
        onSuccess={(s) => {
          setCheckoutTarget(null);
          setToast(
            `Checked out Bay ${s.bay_number}: ${s.kwh_delivered?.toFixed(2)} kWh · ${formatDuration(s.dwell_minutes ?? 0)}`
          );
          void loadData();
        }}
        onCancelled={(s) => {
          setCheckoutTarget(null);
          setToast(`Cancelled session on Bay ${s.bay_number}.`);
          void loadData();
        }}
      />

      {/* Quick M-Pesa Reconciliation Modal */}
      <ReconcileModal
        session={reconcileTarget}
        onClose={() => setReconcileTarget(null)}
        onSuccess={(s) => {
          setReconcileTarget(null);
          setToast(`Reconciled M-Pesa for ${s.rider_name || s.rider_phone}.`);
          void loadData();
        }}
      />
    </div>
  );
}

/* ---------------- Check-In Modal ---------------- */

function CheckInModal({
  open,
  defaultBay,
  bays,
  onClose,
  onSuccess,
}: {
  open: boolean;
  defaultBay: number;
  bays: BaySuggestion[];
  onClose: () => void;
  onSuccess: (s: ChargingSession) => void;
}) {
  const [bayNumber, setBayNumber] = useState(defaultBay);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [bikeModel, setBikeModel] = useState(BIKE_MODELS[0]);
  const [batteryModel, setBatteryModel] = useState(BATTERY_MODELS[0]);
  const [startTime, setStartTime] = useState(nowEATInput);
  const [startSoc, setStartSoc] = useState("");
  const [initialMeter, setInitialMeter] = useState("0");
  const [suggestions, setSuggestions] = useState<RiderSuggestion[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBayNumber(defaultBay);
    const b = bays.find((x) => x.bay_number === defaultBay);
    setInitialMeter(b ? b.last_meter_kwh.toFixed(2) : "0");
    setPhone("");
    setName("");
    setBikeModel(BIKE_MODELS[0]);
    setBatteryModel(BATTERY_MODELS[0]);
    setStartTime(nowEATInput());
    setStartSoc("");
    setSuggestions([]);
    setError(null);
  }, [open, defaultBay, bays]);

  useEffect(() => {
    if (!open || phone.trim().length < 4) {
      setSuggestions([]);
      return;
    }
    const handle = window.setTimeout(async () => {
      try {
        const res = await api.lookupRiders(phone.trim());
        setSuggestions(res);
      } catch {
        setSuggestions([]);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [phone, open]);

  function handleSelectBay(bay: number) {
    setBayNumber(bay);
    const b = bays.find((x) => x.bay_number === bay);
    if (b) setInitialMeter(b.last_meter_kwh.toFixed(2));
  }

  function applyRider(r: RiderSuggestion) {
    setPhone(r.rider_phone);
    if (r.rider_name) setName(r.rider_name);
    setBikeModel(r.bike_model);
    setBatteryModel(r.battery_model);
    setSuggestions([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.checkIn({
        rider_phone: phone,
        rider_name: name || null,
        bike_model: bikeModel,
        battery_model: batteryModel,
        bay_number: bayNumber,
        started_at: eatInputToUTCISO(startTime),
        start_soc_pct: startSoc !== "" ? Number(startSoc) : null,
        initial_meter_kwh: Number(initialMeter),
      });
      onSuccess(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to check in rider");
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls = "themed-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm";

  return (
    <Modal
      open={open}
      title="Rider Check-In"
      subtitle="Times are recorded in Nairobi time (EAT, UTC+3)."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <span className="block text-xs font-medium text-secondary mb-1.5">Charging Bay</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {bays.map((b) => (
              <button
                key={b.bay_number}
                type="button"
                disabled={b.is_occupied}
                onClick={() => handleSelectBay(b.bay_number)}
                className={`h-11 rounded-xl border text-sm font-semibold tabular-nums transition cursor-pointer ${
                  b.is_occupied
                    ? "border-edge bg-surface-subtle text-faint cursor-not-allowed line-through opacity-60"
                    : bayNumber === b.bay_number
                    ? "accent-emerald-soft"
                    : "border-edge-strong bg-surface-input text-secondary hover:border-muted"
                }`}
              >
                B{b.bay_number}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <label className="block text-xs font-medium text-secondary">
            Rider Phone *
            <input
              type="tel"
              required
              autoFocus
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0712 345 678"
              className={inputCls}
            />
          </label>
          {suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-xl border border-edge-strong bg-surface shadow-xl overflow-hidden">
              {suggestions.map((r) => (
                <button
                  key={r.rider_phone}
                  type="button"
                  onClick={() => applyRider(r)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-surface-hover transition cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-primary">{r.rider_name || r.rider_phone}</p>
                    <p className="text-muted">
                      {r.rider_phone} · {r.bike_model} ({r.battery_model})
                    </p>
                  </div>
                  <Badge tone="sky">{r.visit_count} visits</Badge>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-secondary">
            Rider Name
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rider #01"
              className={inputCls}
            />
          </label>
          <label className="block text-xs font-medium text-secondary">
            Start Time (EAT) *
            <input
              type="datetime-local"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-secondary">
            Bike Model *
            <select value={bikeModel} onChange={(e) => setBikeModel(e.target.value)} className={inputCls}>
              {BIKE_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-secondary">
            Battery Model *
            <select
              value={batteryModel}
              onChange={(e) => setBatteryModel(e.target.value)}
              className={inputCls}
            >
              {BATTERY_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-secondary">
            Initial Meter (kWh) *
            <input
              type="number"
              step="0.01"
              min={0}
              required
              value={initialMeter}
              onChange={(e) => setInitialMeter(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
          <label className="block text-xs font-medium text-secondary">
            Starting SoC % (optional)
            <input
              type="number"
              min={0}
              max={100}
              step="1"
              value={startSoc}
              onChange={(e) => setStartSoc(e.target.value)}
              placeholder="e.g. 22"
              className={`${inputCls} tabular-nums`}
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="h-12 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
        >
          {submitting ? "Checking In..." : `Start Charging on Bay ${bayNumber}`}
        </button>
      </form>
    </Modal>
  );
}

/* ---------------- Check-Out Modal ---------------- */

function CheckOutModal({
  session,
  station,
  onClose,
  onSuccess,
  onCancelled,
}: {
  session: ChargingSession | null;
  station: StationSettings | null;
  onClose: () => void;
  onSuccess: (s: ChargingSession) => void;
  onCancelled: (s: ChargingSession) => void;
}) {
  const [endTime, setEndTime] = useState(nowEATInput);
  const [finalMeter, setFinalMeter] = useState("");
  const [endSoc, setEndSoc] = useState("");
  const [mpesaCode, setMpesaCode] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [waived, setWaived] = useState(false);
  const [usedCafe, setUsedCafe] = useState(false);
  const [usedRepair, setUsedRepair] = useState(false);
  const [usedShower, setUsedShower] = useState(false);
  const [usedPhone, setUsedPhone] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    setEndTime(nowEATInput());
    setFinalMeter("");
    setEndSoc("");
    setMpesaCode("");
    setAmountPaid("");
    setWaived(false);
    setUsedCafe(false);
    setUsedRepair(false);
    setUsedShower(false);
    setUsedPhone(false);
    setNotes("");
    setError(null);
  }, [session]);

  const kwhPreview = useMemo(() => {
    if (!session || finalMeter === "") return null;
    const val = Number(finalMeter);
    if (Number.isNaN(val)) return null;
    return val - session.initial_meter_kwh;
  }, [session, finalMeter]);

  const dwellPreview = useMemo(() => {
    if (!session || !endTime) return null;
    const endMs = new Date(eatInputToUTCISO(endTime)).getTime();
    const startMs = new Date(session.started_at).getTime();
    if (Number.isNaN(endMs)) return null;
    return (endMs - startMs) / 60000;
  }, [session, endTime]);

  const suggestedKes = useMemo(() => {
    if (kwhPreview === null || kwhPreview < 0 || !station) return null;
    return Math.round((kwhPreview * station.default_charge_rate_kes_per_kwh) / 5) * 5;
  }, [kwhPreview, station]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.checkOut(session.id, {
        ended_at: eatInputToUTCISO(endTime),
        final_meter_kwh: Number(finalMeter),
        end_soc_pct: endSoc !== "" ? Number(endSoc) : null,
        mpesa_code: waived ? null : mpesaCode.trim() || null,
        amount_paid_kes: waived ? 0 : amountPaid !== "" ? Number(amountPaid) : null,
        payment_waived: waived,
        used_cafe: usedCafe,
        used_bike_repair: usedRepair,
        used_shower: usedShower,
        used_phone_charge: usedPhone,
        notes: notes.trim() || null,
      });
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check-out failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    if (!session) return;
    if (!window.confirm(`Cancel active session on Bay ${session.bay_number}?`)) return;
    setSubmitting(true);
    try {
      const cancelled = await api.cancelSession(session.id);
      onCancelled(cancelled);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel session");
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls = "themed-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm";

  const services = [
    { label: "Café", checked: usedCafe, set: setUsedCafe, icon: Coffee },
    { label: "Bike Repair", checked: usedRepair, set: setUsedRepair, icon: Wrench },
    { label: "Shower", checked: usedShower, set: setUsedShower, icon: Droplets },
    { label: "Phone Charge", checked: usedPhone, set: setUsedPhone, icon: Smartphone },
  ];

  return (
    <Modal
      open={Boolean(session)}
      title={session ? `Check Out — Bay ${session.bay_number}` : "Check Out"}
      subtitle={
        session
          ? `${session.rider_name || session.rider_phone} · ${session.bike_model} · Start ${session.initial_meter_kwh.toFixed(2)} kWh`
          : undefined
      }
      onClose={onClose}
    >
      {session && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
              {error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-edge bg-surface-subtle p-3 text-center">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted flex items-center justify-center gap-1">
                <Zap className="h-3 w-3" style={{ color: "var(--sky-text)" }} />
                Delivered
              </p>
              <p
                className="mt-0.5 text-sm font-bold tabular-nums"
                style={{
                  color:
                    kwhPreview !== null && kwhPreview < 0
                      ? "var(--rose-text)"
                      : "var(--sky-text)",
                }}
              >
                {kwhPreview !== null ? `${kwhPreview.toFixed(2)} kWh` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted flex items-center justify-center gap-1">
                <Clock className="h-3 w-3" style={{ color: "var(--amber-text)" }} />
                Dwell
              </p>
              <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: "var(--amber-text)" }}>
                {dwellPreview !== null && dwellPreview >= 0
                  ? formatDuration(dwellPreview)
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted">Suggested</p>
              <button
                type="button"
                disabled={suggestedKes === null || waived}
                onClick={() => suggestedKes !== null && setAmountPaid(String(suggestedKes))}
                className="mt-0.5 text-sm font-bold hover:underline tabular-nums cursor-pointer disabled:no-underline disabled:opacity-50"
                style={{ color: "var(--emerald-text)" }}
              >
                {suggestedKes !== null ? formatKES(suggestedKes) : "—"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-secondary">
              End Time (EAT) *
              <input
                type="datetime-local"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </label>
            <label className="block text-xs font-medium text-secondary">
              Final Meter (kWh) *
              <input
                type="number"
                step="0.01"
                min={session.initial_meter_kwh}
                required
                autoFocus
                value={finalMeter}
                onChange={(e) => setFinalMeter(e.target.value)}
                placeholder={`> ${session.initial_meter_kwh.toFixed(2)}`}
                className={`${inputCls} tabular-nums`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="block col-span-2 text-xs font-medium text-secondary">
              M-Pesa Code
              <input
                type="text"
                disabled={waived}
                value={mpesaCode}
                onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                placeholder="e.g. SLK9X4M2QP"
                className={`${inputCls} font-mono uppercase disabled:opacity-40`}
              />
            </label>
            <label className="block text-xs font-medium text-secondary">
              Amount (KES)
              <input
                type="number"
                min={0}
                step="1"
                disabled={waived}
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                placeholder={suggestedKes ? String(suggestedKes) : "100"}
                className={`${inputCls} tabular-nums disabled:opacity-40`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <label className="block text-xs font-medium text-secondary">
              Ending SoC % (opt.)
              <input
                type="number"
                min={0}
                max={100}
                value={endSoc}
                onChange={(e) => setEndSoc(e.target.value)}
                placeholder="e.g. 95"
                className={`${inputCls} tabular-nums`}
              />
            </label>
            <label className="mt-5 flex items-center gap-2 text-xs text-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={waived}
                onChange={(e) => setWaived(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-600"
              />
              Free / Waived test session
            </label>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-secondary">
              Mini-economy services used during wait time
            </p>
            <div className="grid grid-cols-2 gap-2">
              {services.map(({ label, checked, set, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => set(!checked)}
                  className={`flex h-12 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-medium transition cursor-pointer ${
                    checked
                      ? "accent-emerald-soft"
                      : "border-edge-strong bg-surface-input text-secondary hover:bg-surface-hover"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="block text-xs font-medium text-secondary">
            Notes (optional)
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Battery balanced, quick turnaround"
              className={inputCls}
            />
          </label>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCancel}
              className="accent-rose-soft h-12 rounded-xl border px-3.5 text-xs font-semibold hover:brightness-95 cursor-pointer"
            >
              Cancel Bay
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-12 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? "Completing..." : "Complete Check-Out"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/* ---------------- Quick M-Pesa Reconciliation Modal ---------------- */

function ReconcileModal({
  session,
  onClose,
  onSuccess,
}: {
  session: ChargingSession | null;
  onClose: () => void;
  onSuccess: (s: ChargingSession) => void;
}) {
  const [mpesaCode, setMpesaCode] = useState("");
  const [amount, setAmount] = useState("");
  const [waived, setWaived] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    setMpesaCode(session.mpesa_code ?? "");
    setAmount(session.amount_paid_kes !== null ? String(session.amount_paid_kes) : "");
    setWaived(false);
    setError(null);
  }, [session]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSession(session.id, {
        mpesa_code: waived ? null : mpesaCode.trim() || null,
        amount_paid_kes: waived ? 0 : amount !== "" ? Number(amount) : null,
        payment_waived: waived,
      });
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reconcile M-Pesa");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(session)}
      title="Reconcile M-Pesa Payment"
      subtitle={
        session
          ? `Session #${session.id} · ${session.rider_name || session.rider_phone} · ${session.kwh_delivered?.toFixed(2) ?? 0} kWh`
          : undefined
      }
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}
        <label className="block text-xs font-medium text-secondary">
          M-Pesa Transaction Code
          <input
            type="text"
            disabled={waived}
            value={mpesaCode}
            onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
            placeholder="SLK9X4M2QP"
            className="themed-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm font-mono uppercase disabled:opacity-40"
          />
        </label>
        <label className="block text-xs font-medium text-secondary">
          Amount Paid (KES)
          <input
            type="number"
            min={0}
            step="1"
            disabled={waived}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="themed-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums disabled:opacity-40"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={waived}
            onChange={(e) => setWaived(e.target.checked)}
            className="h-4 w-4 rounded accent-emerald-600"
          />
          Mark as waived / comped session
        </label>
        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Reconciliation"}
        </button>
      </form>
    </Modal>
  );
}
