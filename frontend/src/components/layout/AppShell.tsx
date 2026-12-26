import { useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  BarChart3,
  CircleDot,
  GitBranch,
  LogOut,
  Map as MapIcon,
  Menu,
  Shield,
  Skull,
  Smartphone,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { ROLE_LABELS } from "../../lib/domain";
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const isMapRoute = location.pathname === "/";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-primary">
      {/* Top Operational Header */}
      <header
        style={{ backgroundColor: "var(--header-bg)" }}
        className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-edge px-3 backdrop-blur-md lg:px-4"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="rounded p-1.5 text-muted hover:bg-surface-hover hover:text-primary lg:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link to="/" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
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
              </div>
              <p className="hidden text-[10px] font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-400/90 sm:block">
                Nairobi Rollout GIS
              </p>
            </div>
          </Link>

          {/* Desktop Primary Nav */}
          <nav aria-label="Main navigation" className="ml-3 hidden items-center gap-1 lg:flex">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-300/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/35"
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

        {/* Right Controls: Theme + Dev Role Switcher + Notifications + Scout PWA link */}
        <div className="flex shrink-0 items-center gap-2">
          {authMode === "jwt_dev" && devUsers.length > 0 && user && (
            <div className="flex items-center gap-1.5">
              <Shield className="hidden h-3.5 w-3.5 text-muted sm:block" aria-hidden="true" />
              <label htmlFor="dev-role-switcher" className="sr-only">
                Switch active dev role
              </label>
              <select
                id="dev-role-switcher"
                value={user.email}
                disabled={switchingRole}
                onChange={(e) => void switchDevUser(e.target.value)}
                className="max-w-[160px] rounded-md border border-edge-strong bg-surface px-2 py-1 text-xs font-medium text-primary focus:border-emerald-500 focus:outline-none sm:max-w-none"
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

          <div className="hidden sm:block">
            <ThemeSwitcher />
          </div>
          <div className="sm:hidden">
            <ThemeCycleButton />
          </div>

          <NotificationCenter />

          <Link
            to="/scout"
            className="hidden items-center gap-1 rounded-md border border-edge bg-surface px-2 py-1 text-[11px] font-medium text-secondary transition hover:border-edge-strong hover:bg-surface-hover hover:text-primary md:inline-flex"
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

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-b border-edge bg-surface px-3 py-2 lg:hidden"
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
                      ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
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
                  PostGIS {health.status}
                </span>
              )}
            </div>
          </div>
        </nav>
      )}

      {/* Subtle Investor Read-Only Strip on non-map pages */}
      {capabilities.isViewer && !isMapRoute && (
        <div className="border-b border-sky-200 bg-sky-50/70 px-4 py-1.5 dark:border-sky-500/20 dark:bg-sky-950/25">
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
