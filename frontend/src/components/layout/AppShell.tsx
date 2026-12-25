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
  Zap,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { ROLE_LABELS } from "../../lib/domain";
import { ViewerReadOnlyNotice } from "../common/Badges";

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
    <div className="flex min-h-screen flex-col bg-[#090d16] text-slate-100">
      {/* Top Operational Header */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/95 px-3 backdrop-blur-xs lg:px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Zap className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight text-white">SPARK</span>
                <span className="text-xs font-medium text-slate-400">Site Planner</span>
              </div>
              <p className="hidden text-[10px] uppercase tracking-wider text-emerald-400/90 sm:block">
                Nairobi Rollout GIS
              </p>
            </div>
          </Link>

          {/* Desktop Primary Nav */}
          <nav aria-label="Main navigation" className="ml-4 hidden items-center gap-1 lg:flex">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/35"
                      : "text-slate-300 hover:bg-slate-900 hover:text-white"
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Right Controls: Dev Role Switcher + User + Scout PWA link */}
        <div className="flex items-center gap-2.5">
          {capabilities.isViewer && (
            <span className="hidden rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-300 xl:inline-flex">
              Read-Only Investor
            </span>
          )}

          {authMode === "jwt_dev" && devUsers.length > 0 && user && (
            <div className="flex items-center gap-1.5">
              <Shield className="hidden h-3.5 w-3.5 text-slate-400 sm:block" aria-hidden="true" />
              <label htmlFor="dev-role-switcher" className="sr-only">
                Switch active dev role
              </label>
              <select
                id="dev-role-switcher"
                value={user.email}
                disabled={switchingRole}
                onChange={(e) => void switchDevUser(e.target.value)}
                className="max-w-[180px] rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-100 focus:border-emerald-500 focus:outline-none sm:max-w-none"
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
            <div className="hidden items-center gap-2 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs sm:flex">
              <span className="font-medium text-white">{user.full_name}</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                {user.role}
              </span>
            </div>
          )}

          <Link
            to="/scout"
            className="hidden items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white md:inline-flex"
            title="Mobile Scout PWA (Phase 5)"
          >
            <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
            <span>/scout</span>
          </Link>

          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-md border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-slate-700 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-b border-slate-800 bg-slate-950 px-3 py-2 lg:hidden"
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
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "text-slate-300 hover:bg-slate-900"
                  }`
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
            <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 text-xs text-slate-400">
              <span>
                {user?.full_name} ({user ? ROLE_LABELS[user.role] : ""})
              </span>
              {health && (
                <span className="font-mono text-[10px] text-emerald-400">
                  PostGIS {health.status}
                </span>
              )}
            </div>
          </div>
        </nav>
      )}

      {/* Subtle Investor Read-Only Strip on non-map pages */}
      {capabilities.isViewer && !isMapRoute && (
        <div className="border-b border-sky-500/20 bg-sky-950/25 px-4 py-1.5">
          <div className="mx-auto flex max-w-7xl items-center justify-between">
            <ViewerReadOnlyNotice compact />
            <span className="hidden text-[11px] text-slate-400 sm:inline">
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
