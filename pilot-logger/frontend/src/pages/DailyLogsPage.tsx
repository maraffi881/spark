import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Gauge,
  Receipt,
  Store,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Badge } from "../components/Badge";
import { StatCard } from "../components/StatCard";
import {
  EXPENSE_CATEGORY_OPTIONS,
  formatKES,
  formatNumber,
  formatShortDate,
  todayEAT,
} from "../lib/format";
import type {
  ExpenseCategory,
  GridMeterLog,
  OperatingExpense,
  RentPeriodType,
  StationSettings,
  TenantRentLog,
  TenantType,
} from "../types";

type LogTab = "rent" | "grid" | "opex";

const TENANT_PRESETS: { type: TenantType; label: string; defaultName: string }[] = [
  { type: "CAFE", label: "Café", defaultName: "Mama Njeri Tea & Mandazi" },
  { type: "MECHANIC", label: "Mechanic", defaultName: "Jua Kali E-Boda Tech" },
  { type: "SHOWER", label: "Shower", defaultName: "Safisha Rider Wash" },
  { type: "OTHER", label: "Other", defaultName: "" },
];

export function DailyLogsPage({ station }: { station: StationSettings | null }) {
  const [tab, setTab] = useState<LogTab>("rent");
  const [rentLogs, setRentLogs] = useState<TenantRentLog[]>([]);
  const [gridLogs, setGridLogs] = useState<GridMeterLog[]>([]);
  const [expenses, setExpenses] = useState<OperatingExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [r, g, o] = await Promise.all([
        api.listTenantRent(),
        api.listGridLogs(),
        api.listExpenses(),
      ]);
      setRentLogs(r);
      setGridLogs(g);
      setExpenses(o);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load daily logs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const totals = useMemo(() => {
    const rent = rentLogs.reduce((acc, r) => acc + r.amount_kes, 0);
    const kplc = gridLogs.reduce((acc, g) => acc + g.kplc_cost_kes, 0);
    const outageMin = gridLogs.reduce((acc, g) => acc + g.outage_minutes, 0);
    const opex = expenses.reduce((acc, o) => acc + o.amount_kes, 0);
    return { rent, kplc, outageMin, opex };
  }, [rentLogs, gridLogs, expenses]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-primary">
          Daily Tenant &amp; Expense Log
        </h1>
        <p className="mt-0.5 text-xs sm:text-sm text-muted">
          Record micro-tenant rent, daily KPLC main meter readings &amp; outages, and station operating costs.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Tenant Rent Logged"
          value={formatKES(totals.rent)}
          subtext={`${rentLogs.length} collections`}
          accent="emerald"
          icon={<Store className="h-4 w-4" />}
        />
        <StatCard
          label="KPLC Energy Cost"
          value={formatKES(totals.kplc)}
          subtext={`${gridLogs.length} daily readings`}
          accent="sky"
          icon={<Gauge className="h-4 w-4" />}
        />
        <StatCard
          label="Logged Outages"
          value={`${totals.outageMin} min`}
          subtext={`${gridLogs.reduce((a, g) => a + g.outage_count, 0)} events`}
          accent="amber"
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <StatCard
          label="Operating Costs"
          value={formatKES(totals.opex)}
          subtext={`${expenses.length} entries`}
          accent="rose"
          icon={<Receipt className="h-4 w-4" />}
        />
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
        <div role="alert" className="accent-rose-soft rounded-xl border px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex gap-1.5 border-b border-edge pb-2 overflow-x-auto">
        {(
          [
            ["rent", "Micro-Tenant Rent", Banknote],
            ["grid", "KPLC Meter & Outages", Gauge],
            ["opex", "Operating Costs", Receipt],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-medium whitespace-nowrap transition cursor-pointer ${
              tab === id
                ? "accent-emerald-soft"
                : "text-muted border-transparent hover:bg-surface-hover hover:text-primary"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="themed-card h-48 animate-pulse rounded-xl" />
      ) : tab === "rent" ? (
        <TenantRentSection
          station={station}
          logs={rentLogs}
          onSaved={(msg) => {
            setToast(msg);
            void loadAll();
          }}
        />
      ) : tab === "grid" ? (
        <GridMeterSection
          station={station}
          logs={gridLogs}
          onSaved={(msg) => {
            setToast(msg);
            void loadAll();
          }}
        />
      ) : (
        <OperatingExpenseSection
          logs={expenses}
          onSaved={(msg) => {
            setToast(msg);
            void loadAll();
          }}
        />
      )}
    </div>
  );
}

/* ---------------- Tenant Rent ---------------- */

function TenantRentSection({
  station,
  logs,
  onSaved,
}: {
  station: StationSettings | null;
  logs: TenantRentLog[];
  onSaved: (msg: string) => void;
}) {
  const [logDate, setLogDate] = useState(todayEAT);
  const [tenantType, setTenantType] = useState<TenantType>("CAFE");
  const [tenantName, setTenantName] = useState("Mama Njeri Tea & Mandazi");
  const [periodType, setPeriodType] = useState<RentPeriodType>("DAILY");
  const [amount, setAmount] = useState(String(station?.default_cafe_rent_kes ?? 500));
  const [mpesaCode, setMpesaCode] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pickPreset(type: TenantType, defaultName: string) {
    setTenantType(type);
    setTenantName(defaultName);
    if (station) {
      const mult = periodType === "WEEKLY" ? 6 : periodType === "MONTHLY" ? 26 : 1;
      const base =
        type === "CAFE"
          ? station.default_cafe_rent_kes
          : type === "MECHANIC"
          ? station.default_mechanic_rent_kes
          : type === "SHOWER"
          ? station.default_shower_rent_kes
          : 0;
      if (base > 0) setAmount(String(base * mult));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createTenantRent({
        log_date: logDate,
        tenant_type: tenantType,
        tenant_name: tenantName,
        period_type: periodType,
        amount_kes: Number(amount),
        mpesa_code: mpesaCode.trim() || null,
        notes: notes.trim() || null,
      });
      setMpesaCode("");
      setNotes("");
      onSaved(`Logged ${formatKES(Number(amount))} rent for ${tenantName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save rent log");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!window.confirm("Delete this tenant rent record?")) return;
    await api.deleteTenantRent(id);
    onSaved("Deleted tenant rent log.");
  }

  const inputCls = "themed-input mt-1 w-full rounded-lg px-3 py-2 text-sm";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
      <form
        onSubmit={handleSubmit}
        className="themed-card lg:col-span-2 rounded-xl p-4 space-y-3.5 h-fit"
      >
        <h2 className="text-sm font-semibold text-primary">Log Tenant Rent Collection</h2>
        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-4 gap-1.5">
          {TENANT_PRESETS.map((p) => (
            <button
              key={p.type}
              type="button"
              onClick={() => pickPreset(p.type, p.defaultName)}
              className={`rounded-lg border py-2 text-xs font-medium transition cursor-pointer ${
                tenantType === p.type
                  ? "accent-emerald-soft"
                  : "border-edge-strong bg-surface-input text-muted hover:text-primary"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Date
            <input
              type="date"
              required
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
          <label className="block text-xs text-secondary">
            Period
            <select
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as RentPeriodType)}
              className={inputCls}
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </label>
        </div>

        <label className="block text-xs text-secondary">
          Tenant Name
          <input
            type="text"
            required
            value={tenantName}
            onChange={(e) => setTenantName(e.target.value)}
            placeholder="e.g. Mama Njeri Café"
            className={inputCls}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Amount (KES) *
            <input
              type="number"
              min={1}
              step="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
          <label className="block text-xs text-secondary">
            M-Pesa Code
            <input
              type="text"
              value={mpesaCode}
              onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
              placeholder="Optional"
              className={`${inputCls} font-mono uppercase`}
            />
          </label>
        </div>

        <label className="block text-xs text-secondary">
          Notes
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes"
            className={inputCls}
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving..." : "Record Rent Payment"}
        </button>
      </form>

      <div className="themed-card lg:col-span-3 overflow-hidden rounded-xl h-fit">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Date</th>
                <th className="px-3.5 py-2.5 font-medium">Tenant</th>
                <th className="px-3.5 py-2.5 font-medium">Period</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Amount</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {logs.slice(0, 40).map((r) => (
                <tr key={r.id} className="hover:bg-surface-hover">
                  <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-secondary">
                    {formatShortDate(r.log_date)}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <p className="font-medium text-primary">{r.tenant_name}</p>
                    <p className="text-[10px] text-faint">
                      {r.tenant_type} {r.mpesa_code ? `· ${r.mpesa_code}` : ""}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <Badge tone={r.period_type === "WEEKLY" ? "sky" : r.period_type === "MONTHLY" ? "amber" : "slate"}>
                      {r.period_type}
                    </Badge>
                  </td>
                  <td
                    className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums"
                    style={{ color: "var(--emerald-text)" }}
                  >
                    {formatKES(r.amount_kes)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(r.id)}
                      aria-label={`Delete rent log ${r.id}`}
                      className="rounded p-1.5 text-faint hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-faint">
                    No tenant rent entries logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Grid / KPLC Meter ---------------- */

function GridMeterSection({
  station,
  logs,
  onSaved,
}: {
  station: StationSettings | null;
  logs: GridMeterLog[];
  onSaved: (msg: string) => void;
}) {
  const latestClosing = logs.length > 0 ? logs[0].closing_meter_kwh : 0;
  const [logDate, setLogDate] = useState(todayEAT);
  const [opening, setOpening] = useState(String(latestClosing));
  const [closing, setClosing] = useState("");
  const [tariff, setTariff] = useState(String(station?.kplc_tariff_kes_per_kwh ?? 24.5));
  const [costOverride, setCostOverride] = useState("");
  const [outageMin, setOutageMin] = useState("0");
  const [outageCount, setOutageCount] = useState("0");
  const [outageNotes, setOutageNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (latestClosing > 0 && opening === "0") {
      setOpening(String(latestClosing));
    }
  }, [latestClosing, opening]);

  const consumed = useMemo(() => {
    if (closing === "") return null;
    return Number(closing) - Number(opening);
  }, [opening, closing]);

  const estCost = useMemo(() => {
    if (costOverride !== "") return Number(costOverride);
    if (consumed === null || consumed < 0) return null;
    return consumed * Number(tariff || 0);
  }, [consumed, tariff, costOverride]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await api.upsertGridLog({
        log_date: logDate,
        opening_meter_kwh: Number(opening),
        closing_meter_kwh: Number(closing),
        tariff_used_kes_per_kwh: Number(tariff),
        kplc_cost_kes_override: costOverride !== "" ? Number(costOverride) : null,
        outage_minutes: Number(outageMin || 0),
        outage_count: Number(outageCount || 0),
        outage_notes: outageNotes.trim() || null,
      });
      setOpening(String(saved.closing_meter_kwh));
      setClosing("");
      setCostOverride("");
      setOutageMin("0");
      setOutageCount("0");
      setOutageNotes("");
      onSaved(`Saved KPLC reading for ${saved.log_date}: ${saved.grid_kwh_consumed.toFixed(1)} kWh.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save KPLC log");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!window.confirm("Delete this grid meter reading?")) return;
    await api.deleteGridLog(id);
    onSaved("Deleted grid meter reading.");
  }

  const inputCls = "themed-input mt-1 w-full rounded-lg px-3 py-2 text-sm tabular-nums";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
      <form
        onSubmit={handleSubmit}
        className="themed-card lg:col-span-2 rounded-xl p-4 space-y-3.5 h-fit"
      >
        <h2 className="text-sm font-semibold text-primary">Daily KPLC Meter &amp; Outage Log</h2>
        <p className="text-[11px] text-muted">
          Re-submitting the same date updates that day&apos;s meter log automatically.
        </p>

        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <label className="block text-xs text-secondary">
          Log Date
          <input
            type="date"
            required
            value={logDate}
            onChange={(e) => setLogDate(e.target.value)}
            className={inputCls}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Opening kWh *
            <input
              type="number"
              step="0.01"
              min={0}
              required
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            Closing kWh *
            <input
              type="number"
              step="0.01"
              min={0}
              required
              value={closing}
              onChange={(e) => setClosing(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-lg border border-edge bg-surface-subtle p-2.5 text-center text-xs tabular-nums">
          <div>
            <p className="text-[10px] uppercase text-muted">Consumed</p>
            <p
              className="font-semibold"
              style={{
                color: consumed !== null && consumed < 0 ? "var(--rose-text)" : "var(--sky-text)",
              }}
            >
              {consumed !== null ? `${consumed.toFixed(1)} kWh` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-muted">Est. KPLC Cost</p>
            <p className="font-semibold" style={{ color: "var(--amber-text)" }}>
              {estCost !== null ? formatKES(estCost) : "—"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Tariff (KES/kWh)
            <input
              type="number"
              step="0.1"
              min={0}
              value={tariff}
              onChange={(e) => setTariff(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            Bill Override (KES)
            <input
              type="number"
              min={0}
              step="1"
              value={costOverride}
              onChange={(e) => setCostOverride(e.target.value)}
              placeholder="Optional"
              className={inputCls}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Outage Minutes
            <input
              type="number"
              min={0}
              max={1440}
              value={outageMin}
              onChange={(e) => setOutageMin(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            Outage Count
            <input
              type="number"
              min={0}
              max={100}
              value={outageCount}
              onChange={(e) => setOutageCount(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>

        <label className="block text-xs text-secondary">
          Outage / Grid Notes
          <input
            type="text"
            value={outageNotes}
            onChange={(e) => setOutageNotes(e.target.value)}
            placeholder="e.g. Feeder trip 14:10–14:45"
            className={inputCls}
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Daily KPLC Reading"}
        </button>
      </form>

      <div className="themed-card lg:col-span-3 overflow-hidden rounded-xl h-fit">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Date</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Meter Range</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Grid kWh</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Cost (KES)</th>
                <th className="px-3.5 py-2.5 font-medium">Outage</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {logs.slice(0, 40).map((g) => (
                <tr key={g.id} className="hover:bg-surface-hover">
                  <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-secondary">
                    {formatShortDate(g.log_date)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap tabular-nums text-muted">
                    {g.opening_meter_kwh.toFixed(1)} → {g.closing_meter_kwh.toFixed(1)}
                  </td>
                  <td
                    className="px-3.5 py-2.5 text-right font-semibold tabular-nums"
                    style={{ color: "var(--sky-text)" }}
                  >
                    {formatNumber(g.grid_kwh_consumed, 1)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-semibold text-primary whitespace-nowrap tabular-nums">
                    {formatKES(g.kplc_cost_kes)}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {g.outage_minutes > 0 ? (
                      <Badge tone="amber">
                        {g.outage_minutes}m ({g.outage_count})
                      </Badge>
                    ) : (
                      <span style={{ color: "var(--emerald-text)" }}>None</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(g.id)}
                      aria-label={`Delete grid log ${g.id}`}
                      className="rounded p-1.5 text-faint hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-faint">
                    No KPLC meter readings logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Operating Expenses ---------------- */

function OperatingExpenseSection({
  logs,
  onSaved,
}: {
  logs: OperatingExpense[];
  onSaved: (msg: string) => void;
}) {
  const [expenseDate, setExpenseDate] = useState(todayEAT);
  const [category, setCategory] = useState<ExpenseCategory>("MAINTENANCE");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [mpesaCode, setMpesaCode] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createExpense({
        expense_date: expenseDate,
        category,
        description,
        amount_kes: Number(amount),
        mpesa_code: mpesaCode.trim() || null,
        is_recurring_monthly: recurring,
      });
      setDescription("");
      setAmount("");
      setMpesaCode("");
      setRecurring(false);
      onSaved("Saved operating expense.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save expense");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!window.confirm("Delete this operating expense?")) return;
    await api.deleteExpense(id);
    onSaved("Deleted operating expense.");
  }

  const labelFor = (cat: string) =>
    EXPENSE_CATEGORY_OPTIONS.find((o) => o.value === cat)?.label ?? cat;

  const inputCls = "themed-input mt-1 w-full rounded-lg px-3 py-2 text-sm";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
      <form
        onSubmit={handleSubmit}
        className="themed-card lg:col-span-2 rounded-xl p-4 space-y-3.5 h-fit"
      >
        <h2 className="text-sm font-semibold text-primary">Log Operating Cost</h2>
        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-secondary">
            Date
            <input
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
          <label className="block text-xs text-secondary">
            Amount (KES) *
            <input
              type="number"
              min={1}
              step="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </label>
        </div>

        <label className="block text-xs text-secondary">
          Category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            className={inputCls}
          >
            {EXPENSE_CATEGORY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-secondary">
          Description *
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Anderson plug replacement"
            className={inputCls}
          />
        </label>

        <label className="block text-xs text-secondary">
          M-Pesa / Receipt Ref
          <input
            type="text"
            value={mpesaCode}
            onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
            placeholder="Optional"
            className={`${inputCls} font-mono uppercase`}
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={recurring}
            onChange={(e) => setRecurring(e.target.checked)}
            className="h-4 w-4 rounded accent-emerald-600"
          />
          Recurring monthly cost
        </label>

        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving..." : "Add Operating Expense"}
        </button>
      </form>

      <div className="themed-card lg:col-span-3 overflow-hidden rounded-xl h-fit">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Date</th>
                <th className="px-3.5 py-2.5 font-medium">Item</th>
                <th className="px-3.5 py-2.5 font-medium">Type</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Amount</th>
                <th className="px-3.5 py-2.5 font-medium text-right">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {logs.slice(0, 40).map((o) => (
                <tr key={o.id} className="hover:bg-surface-hover">
                  <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-secondary">
                    {formatShortDate(o.expense_date)}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <p className="font-medium text-primary">{o.description}</p>
                    <p className="text-[10px] text-faint">{labelFor(o.category)}</p>
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <Badge tone={o.is_recurring_monthly ? "amber" : "slate"}>
                      {o.is_recurring_monthly ? "Monthly" : "One-off"}
                    </Badge>
                  </td>
                  <td
                    className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums"
                    style={{ color: "var(--rose-text)" }}
                  >
                    {formatKES(o.amount_kes)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(o.id)}
                      aria-label={`Delete expense ${o.id}`}
                      className="rounded p-1.5 text-faint hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-faint">
                    No operating expenses logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
