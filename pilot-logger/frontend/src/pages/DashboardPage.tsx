import {
  Activity,
  BatteryCharging,
  Clock,
  Coffee,
  Download,
  FlaskConical,
  Printer,
  ShieldCheck,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Badge } from "../components/Badge";
import { ChartCard, HorizontalBarList, VerticalBarChart } from "../components/Charts";
import { StatCard } from "../components/StatCard";
import {
  daysAgoEAT,
  formatKES,
  formatKESCompact,
  formatMonthLabel,
  formatNumber,
  formatPct,
  formatShortDate,
  formatUSD,
  todayEAT,
} from "../lib/format";
import type { AppMode, DashboardResponse } from "../types";

const RANGE_PRESETS = [
  { label: "7D", days: 6 },
  { label: "14D", days: 13 },
  { label: "30D", days: 29 },
  { label: "60D", days: 59 },
] as const;

export function DashboardPage({
  mode,
  refreshKey,
  onEnterPlayground,
}: {
  mode: AppMode;
  refreshKey: number;
  onEnterPlayground: () => void;
}) {
  const [startDate, setStartDate] = useState(() => daysAgoEAT(29));
  const [endDate, setEndDate] = useState(todayEAT);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard({ start_date: startDate, end_date: endDate });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load unit economics");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshKey]);

  function applyPreset(days: number) {
    setStartDate(daysAgoEAT(days));
    setEndDate(todayEAT());
  }

  const k = data?.kpis;
  const activePreset = RANGE_PRESETS.find(
    (p) => endDate === todayEAT() && startDate === daysAgoEAT(p.days)
  )?.label;

  return (
    <div className="space-y-5">
      {/* Header + Range + Export Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-primary">
            Investor Unit Economics
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-muted">
            {data
              ? `${data.station.station_name} · ${formatShortDate(data.start_date)} – ${formatShortDate(data.end_date)} (${data.days_in_period} days) · FX ${data.station.kes_per_usd} KES/USD`
              : "Live pilot KPIs, energy margin, M-Pesa reconciliation, and station P&L."}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-edge bg-surface-subtle p-0.5">
            {RANGE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.days)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  activePreset === p.label
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-muted hover:text-primary"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="themed-input rounded-lg px-2.5 py-1.5 text-xs tabular-nums"
          />
          <span className="text-xs text-faint">to</span>
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="themed-input rounded-lg px-2.5 py-1.5 text-xs tabular-nums"
          />
        </div>
      </div>

      {/* Export Bar */}
      <div className="no-print themed-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Download
            className="h-3.5 w-3.5"
            style={{ color: mode === "playground" ? "var(--violet-text)" : "var(--emerald-text)" }}
          />
          <span>
            {mode === "playground"
              ? "Playground Sample Exports (CSV & Print — Not Live Data)"
              : "Investor Data Room Exports (CSV & Print)"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={api.exportUrl("unit-economics", startDate, endDate)}
            className="accent-emerald-soft rounded-lg border px-3 py-1.5 text-xs font-medium hover:brightness-95 transition"
          >
            Unit Economics CSV
          </a>
          <a
            href={api.exportUrl("sessions", startDate, endDate)}
            className="rounded-lg border border-edge bg-surface-subtle px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary transition"
          >
            Sessions CSV
          </a>
          <a
            href={api.exportUrl("daily-logs", startDate, endDate)}
            className="rounded-lg border border-edge bg-surface-subtle px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary transition"
          >
            Daily Logs CSV
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-surface-subtle px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary transition cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="accent-rose-soft rounded-xl border px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="themed-card h-24 animate-pulse rounded-xl" />
          ))}
        </div>
      ) : data && k ? (
        <>
          {k.total_sessions === 0 && (
            <div className="themed-card rounded-xl border-dashed p-6 text-center">
              <p className="text-sm font-medium text-primary">
                No completed sessions in this date range yet.
              </p>
              <p className="mt-1 text-xs text-muted">
                Check out a session from the Attendant Desk, or switch to Playground Mode to explore 35 days of sample unit economics.
              </p>
              {mode === "live" && (
                <button
                  type="button"
                  onClick={onEnterPlayground}
                  className="accent-violet-soft mt-3 inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold hover:brightness-95 transition cursor-pointer"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  Open Playground Mode
                </button>
              )}
            </div>
          )}

          {/* Hero KPI Grid (8 Investor Metrics) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Sessions / Day"
              value={formatNumber(k.sessions_per_day, 1)}
              subtext={`${k.total_sessions} completed · ${k.active_sessions} live now`}
              accent="emerald"
              icon={<Activity className="h-4 w-4" />}
            />
            <StatCard
              label="Avg Dwell Time"
              value={`${formatNumber(k.avg_dwell_minutes, 0)} min`}
              subtext={`Median ${formatNumber(k.median_dwell_minutes, 0)} min`}
              accent="amber"
              icon={<Clock className="h-4 w-4" />}
            />
            <StatCard
              label="kWh Sold / Day"
              value={`${formatNumber(k.kwh_sold_per_day, 1)} kWh`}
              subtext={`${formatNumber(k.total_kwh_sold, 0)} total · ${formatNumber(k.avg_kwh_per_session, 2)} / session`}
              accent="sky"
              icon={<Zap className="h-4 w-4" />}
            />
            <StatCard
              label="Revenue / Bay"
              value={formatKES(k.revenue_per_bay_kes)}
              subtext={`${formatUSD(k.revenue_per_bay_usd)} · ${formatKES(k.revenue_per_bay_per_day_kes)}/bay/day`}
              accent="emerald"
              icon={<BatteryCharging className="h-4 w-4" />}
            />

            <StatCard
              label="M-Pesa Reconciliation"
              value={formatPct(k.mpesa_reconciliation_pct, 1)}
              subtext={`${k.mpesa_reconciled_count} matched · ${k.mpesa_unreconciled_count} missing (${formatKES(k.unreconciled_amount_kes)})`}
              accent={k.mpesa_reconciliation_pct >= 95 ? "emerald" : k.mpesa_reconciliation_pct >= 85 ? "amber" : "rose"}
              badge={
                <Badge
                  tone={k.mpesa_reconciliation_pct >= 95 ? "emerald" : k.mpesa_reconciliation_pct >= 85 ? "amber" : "rose"}
                >
                  {k.mpesa_reconciliation_pct >= 95 ? "Audit-ready" : "Review"}
                </Badge>
              }
              icon={<ShieldCheck className="h-4 w-4" />}
            />
            <StatCard
              label="Energy Margin"
              value={formatKES(k.energy_margin_kes)}
              subtext={`${formatUSD(k.energy_margin_usd)} · ${formatPct(k.energy_margin_pct, 1)} margin${
                k.energy_loss_pct !== null ? ` · ${formatPct(k.energy_loss_pct, 1)} loss` : ""
              }`}
              accent={k.energy_margin_kes >= 0 ? "sky" : "rose"}
              badge={
                <Badge tone="slate">
                  {k.energy_cost_source === "GRID_METER"
                    ? "KPLC Meter"
                    : k.energy_cost_source === "HYBRID"
                    ? "Hybrid"
                    : "Est. Tariff"}
                </Badge>
              }
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <StatCard
              label="Mini-Economy Attach"
              value={formatPct(k.mini_economy_attach_rate_pct, 1)}
              subtext={`${k.mini_economy_attach_count} of ${k.total_sessions} riders used ≥1 service`}
              accent="amber"
              icon={<Coffee className="h-4 w-4" />}
            />
            <StatCard
              label="Station NOI (Period)"
              value={formatKES(k.net_operating_income_kes)}
              subtext={`${formatUSD(k.net_operating_income_usd)} · ${formatPct(k.net_margin_pct, 1)} net margin`}
              accent={k.net_operating_income_kes >= 0 ? "emerald" : "rose"}
              badge={
                <Badge tone={k.net_operating_income_kes >= 0 ? "emerald" : "rose"}>
                  {k.net_operating_income_kes >= 0 ? "Positive" : "Ramp / Loss"}
                </Badge>
              }
            />
          </div>

          {/* Charts Row 1 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard
              title="kWh Sold per Day"
              subtitle={`Effective price ${formatKES(k.effective_kes_per_kwh, 1)}/kWh · Total ${formatNumber(k.total_kwh_sold, 1)} kWh`}
              rightSlot={<Badge tone="sky">Uptime {formatPct(k.grid_uptime_pct, 1)}</Badge>}
            >
              <VerticalBarChart
                color="var(--chart-sky)"
                yFormatter={(v) => `${Math.round(v)}`}
                data={data.daily_series.map((d) => ({
                  label: formatShortDate(d.date),
                  value: d.kwh_sold,
                  highlight: d.outage_minutes > 0,
                  tooltipTitle: d.date,
                  tooltipLines: [
                    `${d.kwh_sold.toFixed(1)} kWh sold (${d.sessions} sessions)`,
                    `Revenue: ${formatKES(d.charging_revenue_kes)}`,
                    d.outage_minutes > 0 ? `Outage: ${d.outage_minutes} min` : "Grid: 0 outage",
                  ],
                }))}
              />
            </ChartCard>

            <ChartCard
              title="Energy Margin: Revenue vs KPLC Cost"
              subtitle={`Charging Rev ${formatKES(k.charging_revenue_kes)} − KPLC ${formatKES(k.energy_cost_kes)}`}
            >
              <VerticalBarChart
                color="var(--chart-emerald)"
                secondaryColor="var(--chart-amber)"
                yFormatter={formatKESCompact}
                legend={[
                  { label: "Charging Revenue (KES)", color: "var(--chart-emerald)" },
                  { label: "KPLC Cost (KES)", color: "var(--chart-amber)" },
                ]}
                data={data.daily_series.map((d) => ({
                  label: formatShortDate(d.date),
                  value: d.charging_revenue_kes,
                  secondaryValue: d.kplc_cost_kes,
                  tooltipTitle: d.date,
                  tooltipLines: [
                    `Revenue: ${formatKES(d.charging_revenue_kes)}`,
                    `KPLC Cost: ${formatKES(d.kplc_cost_kes)}`,
                    `Energy Margin: ${formatKES(d.energy_margin_kes)}`,
                  ],
                }))}
              />
            </ChartCard>
          </div>

          {/* Charts Row 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard
              title="Average Dwell Time by Hour of Day (EAT)"
              subtitle="Identifies peak wait-time congestion & mini-economy monetization windows."
            >
              <VerticalBarChart
                color="var(--chart-amber)"
                yFormatter={(v) => `${Math.round(v)}m`}
                maxLabels={12}
                data={data.dwell_by_hour.map((h) => ({
                  label: `${String(h.hour).padStart(2, "0")}`,
                  value: h.avg_dwell_minutes,
                  tooltipTitle: `${h.label} EAT`,
                  tooltipLines: [
                    `Avg dwell: ${h.avg_dwell_minutes.toFixed(1)} min`,
                    `Sessions: ${h.session_count}`,
                    `Avg charge: ${h.avg_kwh.toFixed(2)} kWh`,
                  ],
                }))}
              />
            </ChartCard>

            <ChartCard
              title="Sessions per Day"
              subtitle={`Target ramp across ${data.station.num_bays} chargers · Avg ${formatNumber(k.sessions_per_day, 1)}/day`}
            >
              <VerticalBarChart
                color="var(--chart-emerald)"
                yFormatter={(v) => `${Math.round(v)}`}
                data={data.daily_series.map((d) => ({
                  label: formatShortDate(d.date),
                  value: d.sessions,
                  tooltipTitle: d.date,
                  tooltipLines: [
                    `${d.sessions} completed sessions`,
                    `Mini-economy attach: ${d.attach_rate_pct.toFixed(1)}%`,
                    `Tenant rent: ${formatKES(d.tenant_rent_kes)}`,
                  ],
                }))}
              />
            </ChartCard>
          </div>

          {/* Breakdown Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard
              title="Mini-Economy Attach Breakdown"
              subtitle="% of completed charging sessions using each service"
            >
              <HorizontalBarList
                items={data.service_attach_breakdown.map((s, idx) => ({
                  key: s.key,
                  label: s.label,
                  valueText: formatPct(s.attach_rate_pct, 1),
                  subText: `(${s.count})`,
                  pct: s.attach_rate_pct,
                  color: [
                    "var(--chart-sky)",
                    "var(--chart-amber)",
                    "var(--chart-emerald)",
                    "var(--chart-slate)",
                  ][idx % 4],
                }))}
              />
            </ChartCard>

            <ChartCard
              title="Revenue by Charging Bay"
              subtitle="Balances load & spots faulty/underused chargers"
            >
              <HorizontalBarList
                items={data.bay_utilization.map((b) => {
                  const maxRev = Math.max(1, ...data.bay_utilization.map((x) => x.revenue_kes));
                  return {
                    key: `bay-${b.bay_number}`,
                    label: `Bay ${b.bay_number}`,
                    valueText: formatKES(b.revenue_kes),
                    subText: `(${formatUSD(b.revenue_usd)} · ${b.sessions} sess)`,
                    pct: (b.revenue_kes / maxRev) * 100,
                    color: "var(--chart-emerald)",
                  };
                })}
              />
            </ChartCard>

            <ChartCard
              title="Operating Expenses Mix"
              subtitle={`Total OpEx: ${formatKES(k.total_opex_kes)} (${formatUSD(k.total_opex_usd)})`}
            >
              <HorizontalBarList
                emptyLabel="No operating expenses logged in range"
                items={data.expense_breakdown.slice(0, 6).map((item) => ({
                  key: item.key,
                  label: item.label,
                  valueText: formatKES(item.amount_kes),
                  subText: `(${item.share_pct.toFixed(0)}%)`,
                  pct: item.share_pct,
                  color: "var(--chart-rose)",
                }))}
              />
            </ChartCard>
          </div>

          {/* Monthly Station P&L Table */}
          <section className="themed-card print-card overflow-hidden rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-primary">Monthly Station P&amp;L</h2>
                <p className="text-xs text-muted">
                  Charging Revenue + Micro-Tenant Rent − KPLC Energy Cost − Operating Expenses
                </p>
              </div>
              <Badge tone="sky">
                Tenant Rent: {formatKES(k.tenant_rent_total_kes)} ({formatUSD(k.tenant_rent_total_usd)})
              </Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Month</th>
                    <th className="px-3 py-2.5 font-medium text-right">Sessions</th>
                    <th className="px-3 py-2.5 font-medium text-right">kWh Sold</th>
                    <th className="px-3 py-2.5 font-medium text-right">Charging Rev</th>
                    <th className="px-3 py-2.5 font-medium text-right">Tenant Rent</th>
                    <th className="px-3 py-2.5 font-medium text-right">KPLC Cost</th>
                    <th className="px-3 py-2.5 font-medium text-right">Energy Margin</th>
                    <th className="px-3 py-2.5 font-medium text-right">OpEx</th>
                    <th className="px-4 py-2.5 font-medium text-right">NOI (KES / USD)</th>
                    <th className="px-4 py-2.5 font-medium text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge-subtle tabular-nums">
                  {data.monthly_pnl.map((row) => (
                    <tr key={row.month} className="hover:bg-surface-hover">
                      <td className="px-4 py-3 font-semibold text-primary whitespace-nowrap">
                        {formatMonthLabel(row.month)}
                      </td>
                      <td className="px-3 py-3 text-right text-secondary">{row.sessions}</td>
                      <td className="px-3 py-3 text-right" style={{ color: "var(--sky-text)" }}>
                        {formatNumber(row.kwh_sold, 1)}
                      </td>
                      <td className="px-3 py-3 text-right text-primary whitespace-nowrap">
                        {formatKES(row.charging_revenue_kes)}
                      </td>
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        style={{ color: "var(--emerald-text)" }}
                      >
                        {formatKES(row.tenant_rent_kes)}
                      </td>
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        style={{ color: "var(--amber-text)" }}
                      >
                        -{formatKES(row.kplc_cost_kes)}
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-primary whitespace-nowrap">
                        {formatKES(row.energy_margin_kes)}
                      </td>
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        style={{ color: "var(--rose-text)" }}
                      >
                        -{formatKES(row.operating_expenses_kes)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span
                          className="font-semibold"
                          style={{
                            color:
                              row.net_operating_income_kes >= 0
                                ? "var(--emerald-text)"
                                : "var(--rose-text)",
                          }}
                        >
                          {formatKES(row.net_operating_income_kes)}
                        </span>
                        <span className="ml-1.5 text-[11px] text-muted">
                          ({formatUSD(row.net_operating_income_usd)})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Badge tone={row.margin_pct >= 0 ? "emerald" : "rose"}>
                          {formatPct(row.margin_pct, 1)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChartCard title="Micro-Tenant Rent Mix" subtitle="Daily & weekly stall collections">
              <HorizontalBarList
                emptyLabel="No tenant rent logged in range"
                items={data.tenant_rent_breakdown.map((t, idx) => ({
                  key: t.key,
                  label: t.label,
                  valueText: formatKES(t.amount_kes),
                  subText: `(${formatUSD(t.amount_usd)} · ${t.share_pct.toFixed(0)}%)`,
                  pct: t.share_pct,
                  color: [
                    "var(--chart-emerald)",
                    "var(--chart-sky)",
                    "var(--chart-amber)",
                    "var(--chart-slate)",
                  ][idx % 4],
                }))}
              />
            </ChartCard>

            <ChartCard title="E-Bike Fleet Mix" subtitle="Completed sessions by bike model">
              <HorizontalBarList
                emptyLabel="No sessions in range"
                items={Object.entries(data.bike_model_mix).map(([model, count]) => ({
                  key: model,
                  label: model,
                  valueText: `${count} sessions`,
                  subText: `(${k.total_sessions ? ((count / k.total_sessions) * 100).toFixed(0) : 0}%)`,
                  pct: k.total_sessions ? (count / k.total_sessions) * 100 : 0,
                  color: "var(--chart-sky)",
                }))}
              />
            </ChartCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
