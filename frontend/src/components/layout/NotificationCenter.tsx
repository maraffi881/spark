import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Mail,
  Play,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { formatDateTime, formatShortDate } from "../../lib/domain";
import type {
  AlertResponse,
  AlertSeverity,
  AlertSummaryResponse,
  AlertType,
  RunChaserResponse,
} from "../../types/api";

const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  CANDIDATE_STALLED: "Stalled Stage",
  MISSING_TITLE_OR_KYC_4A: "4A Title / KYC",
  PERMIT_OR_QUOTE_EXPIRING: "Permit / Quote",
  RING_SCOUTING_LOW_CANDIDATES: "Ring Pipeline",
};

const SEVERITY_BADGE: Record<AlertSeverity, string> = {
  CRITICAL: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  WARNING: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  INFO: "border-sky-500/40 bg-sky-500/15 text-sky-300",
};

type FilterMode = "OPEN" | "ACTIVE" | "RESOLVED";

export function NotificationCenter() {
  const { user, capabilities } = useAuth();
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterMode>("ACTIVE");
  const [summary, setSummary] = useState<AlertSummaryResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [runningChaser, setRunningChaser] = useState(false);
  const [sendEmailDigest, setSendEmailDigest] = useState(false);
  const [lastRun, setLastRun] = useState<RunChaserResponse | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canAct = user ? user.role !== "VIEWER" && user.role !== "FIELD_SCOUT" : false;

  const loadSummary = useCallback(async () => {
    try {
      const data = await api.getAlertsSummary();
      setSummary(data);
    } catch {
      // silent background badge refresh failure
    }
  }, []);

  const loadAlerts = useCallback(async (mode: FilterMode) => {
    setLoading(true);
    setError(null);
    try {
      const data =
        mode === "OPEN"
          ? await api.listAlerts({ status: "OPEN", limit: 50 })
          : mode === "RESOLVED"
            ? await api.listAlerts({ status: "RESOLVED", include_resolved: true, limit: 50 })
            : await api.listAlerts({ include_resolved: false, limit: 50 });
      setAlerts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alerts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    const timer = window.setInterval(() => void loadSummary(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadSummary]);

  useEffect(() => {
    if (open) {
      void loadAlerts(filter);
      void loadSummary();
    }
  }, [open, filter, loadAlerts, loadSummary]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleRunChaser = async () => {
    setRunningChaser(true);
    setError(null);
    try {
      const res = await api.runPipelineChaser({ send_email: sendEmailDigest });
      setLastRun(res);
      await Promise.all([loadAlerts(filter), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run pipeline chaser");
    } finally {
      setRunningChaser(false);
    }
  };

  const handleAck = async (alertId: string) => {
    setActionBusyId(alertId);
    setError(null);
    try {
      await api.acknowledgeAlert(alertId);
      await Promise.all([loadAlerts(filter), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to acknowledge alert");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleResolve = async (alertId: string) => {
    setActionBusyId(alertId);
    setError(null);
    try {
      await api.resolveAlert(alertId);
      await Promise.all([loadAlerts(filter), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve alert");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenLink = (alert: AlertResponse) => {
    const linkPath = alert.metadata_json?.link_path;
    if (typeof linkPath === "string" && linkPath.startsWith("/")) {
      setOpen(false);
      navigate(linkPath);
      return;
    }
    if (alert.entity_type === "site_candidate") {
      setOpen(false);
      navigate(`/candidates/${alert.entity_id}`);
    } else if (alert.entity_type === "search_ring") {
      setOpen(false);
      navigate(`/rings/${alert.entity_id}/compare`);
    }
  };

  const openCount = summary?.open_count ?? 0;
  const criticalCount = summary?.critical_open_count ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Pipeline alerts (${openCount} open)`}
        aria-expanded={open}
        className={`relative rounded-md border p-1.5 transition ${
          open
            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
            : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white"
        }`}
      >
        <Bell className="h-3.5 w-3.5" />
        {openCount > 0 && (
          <span
            className={`absolute -right-1.5 -top-1.5 flex min-w-[16px] items-center justify-center rounded-full px-1 text-[9.5px] font-bold leading-4 text-white tabular-nums ${
              criticalCount > 0 ? "bg-rose-600" : "bg-amber-600"
            }`}
          >
            {openCount > 99 ? "99+" : openCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notification Center"
          className="fixed inset-x-3 top-16 z-50 flex max-h-[80vh] flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-[410px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3.5 py-2.5">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold text-white">Pipeline Alerts</h2>
                {summary && (
                  <span className="font-mono text-[10px] text-slate-400">
                    {summary.open_count} open · {summary.critical_open_count} crit
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400">
                Stalls (&gt;14d), 4A KYC/title, permit expiry, low-pipeline rings
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Admin / Acq Mgr Chaser Controls */}
          {capabilities.canWritePipeline && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/40 px-3.5 py-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={sendEmailDigest}
                  onChange={(e) => setSendEmailDigest(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
                />
                <Mail className="h-3 w-3 text-slate-400" />
                SMTP digest
              </label>
              <button
                type="button"
                onClick={() => void handleRunChaser()}
                disabled={runningChaser}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {runningChaser ? "Scanning..." : "Run Chaser"}
              </button>
            </div>
          )}

          {/* Last Chaser Run Summary */}
          {lastRun && (
            <div className="border-b border-emerald-500/20 bg-emerald-950/30 px-3.5 py-2 text-[10.5px] text-emerald-200">
              <div className="flex items-center justify-between font-mono">
                <span>
                  Found {lastRun.total_detected} · +{lastRun.created_count} new ·{" "}
                  {lastRun.resolved_count} resolved
                </span>
                <span className="text-emerald-300/80">{lastRun.email_status}</span>
              </div>
              {lastRun.email_detail && (
                <p className="mt-0.5 text-[10px] text-emerald-300/80">{lastRun.email_detail}</p>
              )}
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex items-center gap-1 border-b border-slate-800 px-3.5 py-2">
            {(
              [
                { id: "ACTIVE", label: "Active" },
                { id: "OPEN", label: "Open Only" },
                { id: "RESOLVED", label: "Resolved" },
              ] as { id: FilterMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                  filter === tab.id
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="border-b border-rose-500/30 bg-rose-950/40 px-3.5 py-2 text-[11px] text-rose-200">
              {error}
            </div>
          )}

          {/* Alert List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
            {loading ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">
                Loading alerts...
              </div>
            ) : alerts.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <CheckCheck className="mx-auto h-6 w-6 text-emerald-500/70" />
                <p className="mt-2 text-xs font-medium text-slate-200">No alerts in this view</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {capabilities.canWritePipeline
                    ? "Click Run Chaser above to scan the pipeline now."
                    : "All clear for now."}
                </p>
              </div>
            ) : (
              alerts.map((alert) => {
                const busy = actionBusyId === alert.id;
                const SevIcon =
                  alert.severity === "CRITICAL"
                    ? ShieldAlert
                    : alert.severity === "WARNING"
                      ? AlertTriangle
                      : Clock;
                return (
                  <div
                    key={alert.id}
                    className={`px-3.5 py-2.5 transition hover:bg-slate-900/60 ${
                      alert.status === "ACKNOWLEDGED" ? "opacity-80" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${SEVERITY_BADGE[alert.severity]}`}
                        >
                          <SevIcon className="h-2.5 w-2.5" />
                          {alert.severity}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-300">
                          {ALERT_TYPE_LABELS[alert.alert_type] ?? alert.alert_type}
                        </span>
                        {alert.status !== "OPEN" && (
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[9px] text-slate-400 ring-1 ring-inset ring-slate-700">
                            {alert.status}
                          </span>
                        )}
                      </div>
                      {alert.due_date && (
                        <span className="shrink-0 font-mono text-[9.5px] text-amber-300">
                          Due {formatShortDate(alert.due_date)}
                        </span>
                      )}
                    </div>

                    <p className="mt-1.5 text-xs font-semibold text-white">{alert.title}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-300">{alert.message}</p>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[9.5px] text-slate-500">
                        Seen {formatDateTime(alert.last_seen_at)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenLink(alert)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-slate-500 hover:text-white"
                        >
                          Open
                          <ExternalLink className="h-2.5 w-2.5" />
                        </button>
                        {canAct && alert.status === "OPEN" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAck(alert.id)}
                            className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                          >
                            <Check className="h-2.5 w-2.5" />
                            Ack
                          </button>
                        )}
                        {canAct && alert.status !== "RESOLVED" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleResolve(alert.id)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
