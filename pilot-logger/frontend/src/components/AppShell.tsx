import { BarChart3, ClipboardList, Settings, Zap } from "lucide-react";
import type { ReactNode } from "react";
import type { StationSettings } from "../types";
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
  station,
  activeCount,
  actor,
  onOpenSettings,
  children,
}: {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  station: StationSettings | null;
  activeCount: number;
  actor: string;
  onOpenSettings: () => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary transition-colors duration-150">
      {/* Top Bar */}
      <header
        className="no-print sticky top-0 z-30 border-b border-edge backdrop-blur-md"
        style={{ backgroundColor: "var(--header-bg)" }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="accent-emerald-soft flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
              <Zap className="h-4 w-4" strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-primary">
                  SPARK Pilot #1
                </span>
                <span className="hidden sm:inline-block rounded border border-edge bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-secondary tabular-nums">
                  {station?.station_code ?? "SPARK-KE-NBO-001"}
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
                      ? "accent-emerald-soft"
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
          <div className="flex items-center gap-2 shrink-0">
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
                style={{ color: active ? "var(--emerald-text)" : "var(--text-muted)" }}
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
                    style={{ backgroundColor: "var(--emerald-solid)" }}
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
