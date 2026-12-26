import {
  BarChart3,
  ClipboardList,
  FlaskConical,
  Radio,
  RotateCcw,
  Settings,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import type { AppMode, StationSettings } from "../types";
import { ThemeCycleButton, ThemeSwitcher } from "./ThemeSwitcher";

export type AppTab = "desk" | "logs" | "dashboard";

const NAV_ITEMS: { id: AppTab; label: string; shortLabel: string; icon: typeof Zap }[] = [
  { id: "desk", label: "Attendant Desk", shortLabel: "Check-In/Out", icon: Zap },
  { id: "logs", label: "Daily Logs", shortLabel: "Daily Logs", icon: ClipboardList },
  { id: "dashboard", label: "Unit Economics", shortLabel: "Dashboard", icon: BarChart3 },
];

export function AppShell({
  activeTab,
  onTabChange,
  mode,
  onModeChange,
  onResetPlayground,
  resettingPlayground,
  station,
  activeCount,
  actor,
  onOpenSettings,
  children,
}: {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  mode: AppMode;
  onModeChange: (next: AppMode) => void;
  onResetPlayground: () => void;
  resettingPlayground: boolean;
  station: StationSettings | null;
  activeCount: number;
  actor: string;
  onOpenSettings: () => void;
  children: ReactNode;
}) {
  const isPlayground = mode === "playground";

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary transition-colors duration-150">
      {/* Sticky Top Chrome (Header + Playground Banner) */}
      <div className="no-print sticky top-0 z-30">
        <header
          className="border-b border-edge backdrop-blur-md"
          style={{ backgroundColor: "var(--header-bg)" }}
        >
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 sm:gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                  isPlayground ? "accent-violet-soft" : "accent-emerald-soft"
                }`}
              >
                {isPlayground ? (
                  <FlaskConical className="h-4 w-4" strokeWidth={2.2} />
                ) : (
                  <Zap className="h-4 w-4" strokeWidth={2.4} />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tracking-tight text-primary truncate">
                    SPARK Pilot #1
                  </span>
                  <span
                    className={`hidden sm:inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                      isPlayground
                        ? "accent-violet-soft"
                        : "border-edge bg-surface-subtle text-secondary"
                    }`}
                  >
                    {isPlayground ? "PLAYGROUND" : station?.station_code ?? "SPARK-KE-NBO-001"}
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted">
                  {station?.station_name ?? "Nairobi Vocational School Pilot"}
                </p>
              </div>
            </div>

            {/* Desktop Navigation */}
            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onTabChange(id)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? isPlayground
                          ? "accent-violet-soft"
                          : "accent-emerald-soft"
                        : "text-muted border-transparent hover:bg-surface-hover hover:text-primary"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                    {id === "desk" && activeCount > 0 && (
                      <span className="accent-amber-soft rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none">
                        {activeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Live / Playground Mode Toggle */}
              <div
                role="group"
                aria-label="Workspace mode"
                className="inline-flex items-center rounded-lg border border-edge bg-surface-subtle p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onModeChange("live")}
                  aria-pressed={!isPlayground}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 sm:px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    !isPlayground
                      ? "bg-surface text-primary shadow-xs"
                      : "text-muted hover:text-primary"
                  }`}
                >
                  <Radio
                    className="h-3 w-3"
                    style={{ color: !isPlayground ? "var(--emerald-text)" : undefined }}
                  />
                  <span>Live</span>
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange("playground")}
                  aria-pressed={isPlayground}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 sm:px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    isPlayground
                      ? "accent-violet-soft border shadow-xs"
                      : "text-muted hover:text-primary"
                  }`}
                >
                  <FlaskConical className="h-3 w-3" />
                  <span>Playground</span>
                </button>
              </div>

              {station && (
                <span className="hidden xl:inline-flex items-center rounded-lg border border-edge bg-surface-subtle px-2.5 py-1 text-[11px] text-muted tabular-nums">
                  FX {station.kes_per_usd.toFixed(1)} · KPLC {station.kplc_tariff_kes_per_kwh.toFixed(1)}/kWh
                </span>
              )}
              <div className="hidden sm:block">
                <ThemeSwitcher />
              </div>
              <div className="sm:hidden">
                <ThemeCycleButton />
              </div>
              <span
                className="hidden lg:inline-block max-w-[120px] truncate text-[11px] text-faint"
                title={`Signed in as ${actor}`}
              >
                {actor}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Station settings"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-edge bg-surface text-secondary hover:bg-surface-hover hover:text-primary transition-colors cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Persistent Playground Sandbox Banner */}
        {isPlayground && (
          <div
            role="status"
            aria-label="Playground mode active"
            className="playground-banner border-b backdrop-blur-md"
          >
            <div className="mx-auto flex flex-wrap items-center justify-between gap-2 max-w-7xl px-4 sm:px-6 py-2">
              <div className="flex items-center gap-2 text-xs min-w-0">
                <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold">Playground Mode</span>
                <span className="hidden sm:inline opacity-90">
                  — Exploring isolated sample data. Try check-ins, M-Pesa &amp; daily logs freely without affecting live station records.
                </span>
                <span className="sm:hidden opacity-90 truncate">
                  — Sample data only (safe to test).
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={resettingPlayground}
                  onClick={onResetPlayground}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition hover:brightness-95 cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--surface)",
                    borderColor: "var(--violet-soft-border)",
                    color: "var(--violet-text)",
                  }}
                >
                  <RotateCcw className={`h-3 w-3 ${resettingPlayground ? "animate-spin" : ""}`} />
                  {resettingPlayground ? "Resetting..." : "Reset Sample Data"}
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange("live")}
                  className="inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition cursor-pointer"
                  style={{ backgroundColor: "var(--violet-solid)" }}
                >
                  Exit to Live
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Print-only watermark when printing from Playground */}
      {isPlayground && (
        <div className="print-only border-b-2 border-slate-400 px-6 py-2 text-center text-xs font-bold uppercase tracking-wider text-slate-700">
          PLAYGROUND SANDBOX — SAMPLE DATA ONLY (NOT LIVE STATION RECORDS)
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6 sm:py-6 pb-24 md:pb-8">
        {children}
      </main>

      {/* Mobile/Tablet Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-edge backdrop-blur-md pb-safe"
        style={{ backgroundColor: "var(--header-bg)" }}
      >
        <div className="grid grid-cols-3 h-14">
          {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer"
                style={{
                  color: active
                    ? isPlayground
                      ? "var(--violet-text)"
                      : "var(--emerald-text)"
                    : "var(--text-muted)",
                }}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {id === "desk" && activeCount > 0 && (
                    <span
                      className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-slate-950 tabular-nums"
                      style={{ backgroundColor: "var(--amber-solid)" }}
                    >
                      {activeCount}
                    </span>
                  )}
                </div>
                <span>{shortLabel}</span>
                {active && (
                  <span
                    className="absolute top-0 inset-x-6 h-0.5 rounded-full"
                    style={{
                      backgroundColor: isPlayground
                        ? "var(--violet-solid)"
                        : "var(--emerald-solid)",
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
