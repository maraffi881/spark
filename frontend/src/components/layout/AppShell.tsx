import { useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  CircleDot,
  FlaskConical,
  GitBranch,
  LogOut,
  Map as MapIcon,
  Menu,
  Radio,
  RotateCcw,
  Shield,
  Skull,
  Smartphone,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useMode } from "../../context/ModeContext";
import { ROLE_LABELS } from "../../lib/domain";
import type { AppMode } from "../../types/api";
import { ViewerReadOnlyNotice } from "../common/Badges";
import { ThemeCycleButton, ThemeSwitcher } from "../common/ThemeSwitcher";
import { NotificationCenter } from "./NotificationCenter";

const NAV_ITEMS = [
  { to: "/", label: "Map View", icon: MapIcon, end: true },
  { to: "/rings", label: "Search Rings", icon: CircleDot, end: false },
  { to: "/candidates", label: "Candidates Pipeline", icon: GitBranch, end: false },
  { to: "/graveyard", label: "Graveyard", icon: Skull, end: false },
  { to: "/investor", label: "Investor Summary", icon: BarChart3, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const {
    user,
    health,
    devUsers,
    authMode,
    switchingRole,
    capabilities,
    switchDevUser,
    logout,
  } = useAuth();
  const {
    mode,
    isPlayground,
    modeVersion,
    resettingPlayground,
    resetError,
    setMode,
    resetPlayground,
    clearResetError,
  } = useMode();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const isMapRoute = location.pathname === "/";

  const handleModeChange = (next: AppMode) => {
    if (next === mode) return;
    // Leave single-entity detail routes whose UUIDs belong only to the previous database
    if (/^\/candidates\/[^/]+/.test(location.pathname)) {
      navigate("/candidates", { replace: true });
    } else if (/^\/rings\/[^/]+/.test(location.pathname)) {
      navigate("/rings", { replace: true });
    }
    setMode(next);
  };

  return (
    <div
      className={`flex flex-col bg-canvas text-primary ${
        isMapRoute ? "h-screen overflow-hidden" : "min-h-screen"
      }`}
    >
      {/* Sticky Top Chrome (Header + Playground Banner) */}
      <div className="no-print sticky top-0 z-30 shrink-0">
        <header
          style={{ backgroundColor: "var(--header-bg)" }}
          className="flex h-14 items-center justify-between gap-2 border-b border-edge px-3 backdrop-blur-md lg:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 lg:gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded p-1.5 text-muted hover:bg-surface-hover hover:text-primary lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link to="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
              <div className="flex h-8 shrink-0 items-center rounded-md bg-white px-2 py-1 ring-1 ring-slate-200/80 dark:shadow-xs dark:ring-slate-700/60">
                <img
                  src="/branding/voltbay-logo-primary.png"
                  alt="VoltBay"
                  className="h-5 w-auto object-contain"
                />
              </div>
              <div className="leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-primary">Site Planner</span>
                  {isPlayground && (
                    <span className="accent-violet-soft hidden rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider 2xl:inline-block">
                      Playground
                    </span>
                  )}
                </div>
                <p
                  className={`hidden text-[10px] font-medium uppercase tracking-wider xl:block ${
                    isPlayground
                      ? "text-violet-700 dark:text-violet-300"
                      : "text-emerald-700 dark:text-emerald-400/90"
                  }`}
                >
                  Nairobi Rollout GIS
                </p>
              </div>
            </Link>

            {/* Desktop Primary Nav */}
            <nav
              aria-label="Main navigation"
              className="ml-1 hidden min-w-0 items-center gap-0.5 overflow-x-auto lg:flex"
            >
              {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? isPlayground
                          ? "accent-violet-soft border"
                          : "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-300/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/35"
                        : "text-secondary hover:bg-surface-hover hover:text-primary"
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Right Controls: Live/Playground Toggle + Dev Role Switcher + Theme + Alerts + /scout */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Live / Playground Mode Toggle */}
            <div
              role="group"
              aria-label="Workspace mode"
              className="inline-flex items-center rounded-lg border border-edge-strong bg-surface-subtle p-0.5"
            >
              <button
                type="button"
                onClick={() => handleModeChange("live")}
                aria-pressed={!isPlayground}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition sm:px-2.5 ${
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
                onClick={() => handleModeChange("playground")}
                aria-pressed={isPlayground}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition sm:px-2.5 ${
                  isPlayground
                    ? "accent-violet-soft border shadow-xs"
                    : "text-muted hover:text-primary"
                }`}
              >
                <FlaskConical className="h-3 w-3" />
                <span>Playground</span>
              </button>
            </div>

            {authMode === "jwt_dev" && devUsers.length > 0 && user && (
              <div className="flex items-center gap-1">
                <Shield className="hidden h-3.5 w-3.5 text-muted 2xl:block" aria-hidden="true" />
                <label htmlFor="dev-role-switcher" className="sr-only">
                  Switch active dev role
                </label>
                <select
                  id="dev-role-switcher"
                  value={user.email}
                  disabled={switchingRole}
                  onChange={(e) => void switchDevUser(e.target.value)}
                  className="max-w-[125px] rounded-md border border-edge-strong bg-surface px-2 py-1 text-xs font-medium text-primary focus:border-emerald-500 focus:outline-none xl:max-w-[155px] 2xl:max-w-[205px]"
                  title="Instant Dev Role Switcher (AUTH_MODE=jwt_dev)"
                >
                  {devUsers.map((u) => (
                    <option key={u.id} value={u.email}>
                      {u.role} — {u.full_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {authMode !== "jwt_dev" && user && (
              <div className="hidden items-center gap-2 rounded-md border border-edge bg-surface px-2.5 py-1 text-xs sm:flex">
                <span className="font-medium text-primary">{user.full_name}</span>
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-slate-800 dark:text-emerald-300">
                  {user.role}
                </span>
              </div>
            )}

            <div className="hidden 2xl:block">
              <ThemeSwitcher />
            </div>
            <div className="2xl:hidden">
              <ThemeCycleButton />
            </div>

            <NotificationCenter key={`${mode}-${modeVersion}`} />

            <Link
              to="/scout"
              className="hidden items-center gap-1 rounded-md border border-edge bg-surface px-2 py-1 text-[11px] font-medium text-secondary transition hover:border-edge-strong hover:bg-surface-hover hover:text-primary xl:inline-flex"
              title="Installable Offline-First Mobile Scout PWA"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>/scout</span>
            </Link>

            <button
              type="button"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
              className="cursor-pointer rounded-md border border-edge bg-surface p-1.5 text-muted transition hover:border-edge-strong hover:bg-surface-hover hover:text-primary"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Persistent Playground Sandbox Banner */}
        {isPlayground && (
          <div
            role="status"
            aria-label="Playground mode active"
            className="playground-banner border-b backdrop-blur-md"
          >
            <div className="mx-auto flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 lg:px-4">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold">Playground Mode</span>
                <span className="hidden opacity-90 sm:inline">
                  — Exploring isolated Nairobi sample data. Create rings, drop pins, score lots, or
                  test NTP handoffs freely without affecting live operational records.
                </span>
                <span className="truncate opacity-90 sm:hidden">
                  — Isolated sample data (safe to test).
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {resetError && (
                  <button
                    type="button"
                    onClick={clearResetError}
                    className="rounded border border-rose-400/60 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                    title="Click to dismiss"
                  >
                    Reset failed: {resetError}
                  </button>
                )}
                <button
                  type="button"
                  disabled={resettingPlayground}
                  onClick={() => void resetPlayground()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition hover:brightness-95 disabled:opacity-50"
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
                  onClick={() => handleModeChange("live")}
                  className="inline-flex cursor-pointer items-center rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition hover:brightness-110"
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
          PLAYGROUND SANDBOX — SAMPLE DATA ONLY (NOT LIVE OPERATIONAL RECORDS)
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="no-print border-b border-edge bg-surface px-3 py-2 lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
                    isActive
                      ? isPlayground
                        ? "accent-violet-soft border"
                        : "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "text-secondary hover:bg-surface-hover"
                  }`
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
            <div className="mt-2 flex items-center justify-between border-t border-edge pt-2 text-xs text-muted">
              <span>
                {user?.full_name} ({user ? ROLE_LABELS[user.role] : ""})
              </span>
              {health && (
                <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                  PostGIS {health.status} · {mode.toUpperCase()}
                </span>
              )}
            </div>
          </div>
        </nav>
      )}

      {/* Subtle Investor Read-Only Strip on non-map pages */}
      {capabilities.isViewer && !isMapRoute && (
        <div className="no-print border-b border-sky-200 bg-sky-50/70 px-4 py-1.5 dark:border-sky-500/20 dark:bg-sky-950/25">
          <div className="mx-auto flex max-w-7xl items-center justify-between">
            <ViewerReadOnlyNotice compact />
            <span className="hidden text-[11px] text-muted sm:inline">
              Signed in as {user?.full_name}
            </span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className={isMapRoute ? "relative flex-1 overflow-hidden" : "flex-1"}>
        {children}
      </main>
    </div>
  );
}
