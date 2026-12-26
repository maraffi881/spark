import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { ROLE_LABELS } from "../../lib/domain";
import { ErrorBanner } from "../common/EmptyErrorState";
import { ThemeSwitcher } from "../common/ThemeSwitcher";

export function LoginScreen() {
  const { authMode, devUsers, health, loginWithCredentials, switchDevUser, error, refreshAuth } =
    useAuth();
  const [email, setEmail] = useState("admin@voltbay.ke");
  const [password, setPassword] = useState("voltbay-dev-pass");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await loginWithCredentials(email, password);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (userEmail: string) => {
    setSubmitting(true);
    setFormError(null);
    try {
      await switchDevUser(userEmail);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Quick sign-in failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-canvas px-4 py-10 text-primary">
      <div className="mx-auto w-full max-w-4xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-edge pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex shrink-0 items-center rounded-lg bg-white px-3 py-1.5 shadow-xs ring-1 ring-slate-200/90 dark:ring-slate-700/60">
              <img
                src="/branding/voltbay-logo-primary.png"
                alt="VoltBay"
                className="h-7 w-auto object-contain"
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                VoltBay Network Rollout
              </p>
              <h1 className="text-xl font-bold text-primary">
                Site Planner — Nairobi GIS Console
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {health && (
              <div className="flex items-center gap-2 rounded-md border border-edge bg-surface px-3 py-1.5 text-xs shadow-xs dark:shadow-none">
                <span className="h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                <span className="font-mono text-secondary">
                  PostGIS {health.postgis_version?.split(" ")[0] ?? "OK"}
                </span>
                <span className="text-faint">|</span>
                <span className="font-mono text-muted">{authMode}</span>
              </div>
            )}
            <ThemeSwitcher showLabels />
          </div>
        </div>

        {error && (
          <div className="mb-6">
            <ErrorBanner message={error} onRetry={() => void refreshAuth()} />
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Credentials Sign-In */}
          <section className="rounded-xl border border-edge bg-surface p-6 shadow-xs dark:bg-surface/90 dark:shadow-none lg:col-span-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-primary">Sign In</h2>
            </div>
            <p className="mt-1 text-xs text-muted">
              {authMode === "jwt_dev"
                ? "Local development JWT authentication is active."
                : "Tailscale identity header required or sign in with credentials."}
            </p>

            {formError && (
              <div className="mt-4">
                <ErrorBanner message={formError} />
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-secondary">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-sm text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-secondary"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-sm text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-50"
              >
                {submitting ? "Signing in..." : "Sign In to Site Planner"}
              </button>
            </form>
          </section>

          {/* One-Click Dev Role Switcher */}
          <section className="rounded-xl border border-edge bg-surface p-6 shadow-xs dark:bg-surface/90 dark:shadow-none lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-semibold text-primary">
                  Dev Role Quick-Login ({authMode})
                </h2>
              </div>
              <span className="rounded border border-edge bg-surface-subtle px-2 py-0.5 font-mono text-[10px] text-muted">
                pass: voltbay-dev-pass
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Select a seeded Nairobi persona to verify RBAC controls (including read-only Investor
              mode).
            </p>

            {devUsers.length === 0 ? (
              <p className="mt-6 text-xs text-faint">
                Dev user list unavailable (ensure backend is running with{" "}
                <code>AUTH_MODE=jwt_dev</code> and seeded).
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {devUsers.map((u) => {
                  const isViewer = u.role === "VIEWER";
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleQuickLogin(u.email)}
                      className="flex cursor-pointer flex-col items-start rounded-lg border border-edge bg-surface-input p-3 text-left transition hover:border-emerald-500/60 hover:bg-surface-hover focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-primary">{u.full_name}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            isViewer
                              ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300"
                              : u.role === "ADMIN"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "border-edge bg-surface-subtle text-secondary"
                          }`}
                        >
                          {u.role}
                        </span>
                      </div>
                      <span className="mt-0.5 text-xs text-muted">{ROLE_LABELS[u.role]}</span>
                      <span className="mt-1.5 font-mono text-[11px] text-faint">{u.email}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
