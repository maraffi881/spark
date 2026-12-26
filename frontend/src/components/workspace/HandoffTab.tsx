import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  Download,
  Lock,
  Printer,
  Rocket,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api, ApiError } from "../../lib/api";
import { formatDateTime } from "../../lib/domain";
import type {
  HandoffReadinessResponse,
  InventoryHandoffSnapshotResponse,
  SiteCandidateResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";

interface HandoffTabProps {
  candidate: SiteCandidateResponse;
  readiness: HandoffReadinessResponse | null;
  snapshot: InventoryHandoffSnapshotResponse | null;
  onGraduated: () => Promise<void> | void;
}

export function HandoffTab({
  candidate,
  readiness,
  snapshot,
  onGraduated,
}: HandoffTabProps) {
  const { capabilities } = useAuth();
  const [inventoryId, setInventoryId] = useState(
    readiness?.suggested_inventory_site_id ?? `VB-${candidate.candidate_code}`
  );
  const [moveSiblings, setMoveSiblings] = useState(true);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<{ message: string; details?: string[] } | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleGraduate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.graduateNtp(candidate.id, {
        inventory_site_id: inventoryId.trim() || undefined,
        move_siblings_to_reserve: moveSiblings,
        notes: notes.trim() || undefined,
      });
      setSuccessMsg(
        `NTP issued! Site graduated to Operational Inventory as ${res.inventory_site_id}.` +
          (res.siblings_moved_to_reserve.length
            ? ` Moved to RESERVE_BACKUP: ${res.siblings_moved_to_reserve.join(", ")}.`
            : "")
      );
      await onGraduated();
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ message: err.message, details: err.gateFailures });
      } else {
        setError({
          message: err instanceof Error ? err.message : "Failed to graduate candidate to NTP",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadJson = async () => {
    setDownloading(true);
    setError(null);
    try {
      const blob = await api.fetchHandoffSnapshotJsonBlob(candidate.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${snapshot?.inventory_site_id ?? candidate.candidate_code}-handoff.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : "Failed to download snapshot JSON",
      });
    } finally {
      setDownloading(false);
    }
  };

  const payload = snapshot?.snapshot_payload ?? null;
  const sha =
    payload && typeof payload.integrity_sha256 === "string"
      ? payload.integrity_sha256
      : null;

  return (
    <div className="space-y-5">
      {error && <ErrorBanner message={error.message} details={error.details} />}
      {successMsg && (
        <div className="rounded border border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {successMsg}
        </div>
      )}

      {/* Immutable Snapshot Card (once graduated) */}
      {snapshot && (
        <section className="space-y-4 rounded-lg border border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/25 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <span className="rounded border border-emerald-300 dark:border-emerald-400/50 bg-emerald-50 dark:bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-200">
                  Immutable Handoff Snapshot
                </span>
                <span className="rounded border border-edge-strong bg-surface px-2 py-0.5 font-mono text-[10px] text-secondary">
                  {snapshot.sync_status}
                </span>
              </div>
              <h2 className="mt-2 font-mono text-2xl font-bold text-primary">
                {snapshot.inventory_site_id}
              </h2>
              <p className="mt-0.5 text-xs text-secondary">
                NTP issued {formatDateTime(snapshot.ntp_issued_at)} · Added to Operational Sites
                Mirror as <strong className="text-emerald-800 dark:text-emerald-300">BUILDING</strong>
              </p>
              {sha && (
                <p className="mt-1 font-mono text-[10px] text-muted">
                  SHA-256: {sha.slice(0, 24)}…{sha.slice(-12)}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadJson()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading ? "Preparing..." : "Download JSON"}
              </button>
              <Link
                to={`/candidates/${candidate.id}/handoff-print`}
                className="inline-flex items-center gap-1.5 rounded-md border border-edge-strong bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-200"
              >
                <Printer className="h-3.5 w-3.5" />
                Printable Handoff / PDF
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded border border-emerald-300 dark:border-emerald-500/25 bg-surface-subtle p-2.5">
              <span className="text-[10px] uppercase text-muted">Charging Bays</span>
              <p className="mt-0.5 font-mono font-bold text-primary">
                {String((payload?.tss as Record<string, unknown> | undefined)?.planned_charging_bays ?? "—")}
              </p>
            </div>
            <div className="rounded border border-emerald-300 dark:border-emerald-500/25 bg-surface-subtle p-2.5">
              <span className="text-[10px] uppercase text-muted">Solar / BESS</span>
              <p className="mt-0.5 font-mono font-bold text-primary">
                {String((payload?.tss as Record<string, unknown> | undefined)?.planned_solar_kwp ?? "—")} kWp /{" "}
                {String((payload?.tss as Record<string, unknown> | undefined)?.planned_bess_kwh ?? "—")} kWh
              </p>
            </div>
            <div className="rounded border border-emerald-300 dark:border-emerald-500/25 bg-surface-subtle p-2.5">
              <span className="text-[10px] uppercase text-muted">Permits Locked</span>
              <p className="mt-0.5 font-mono font-bold text-emerald-800 dark:text-emerald-300">
                {Array.isArray(payload?.permits) ? payload.permits.length : 0} records
              </p>
            </div>
            <div className="rounded border border-emerald-300 dark:border-emerald-500/25 bg-surface-subtle p-2.5">
              <span className="text-[10px] uppercase text-muted">Documents Manifest</span>
              <p className="mt-0.5 font-mono font-bold text-primary">
                {Array.isArray(payload?.documents) ? payload.documents.length : 0} files
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Gate Validation Checklist */}
      {readiness && (
        <section className="space-y-3 rounded-lg border border-edge bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-primary">
                Stage 4B Ready-to-Build (NTP) Gate Checklist
              </h2>
              <p className="text-xs text-muted">
                TSS Approved + Ardhisasa Verified + Lease Signed + All Mandatory Permits Approved.
              </p>
            </div>
            <span
              className={`rounded border px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                snapshot || readiness.ready_for_ntp
                  ? "border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                  : "border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300"
              }`}
            >
              {snapshot
                ? "GRADUATED"
                : readiness.ready_for_ntp
                  ? "READY FOR NTP"
                  : "GATES INCOMPLETE"}
            </span>
          </div>

          <ul className="space-y-2">
            {readiness.checks.map((chk) => (
              <li
                key={chk.key}
                className={`flex items-start gap-3 rounded-md border px-3.5 py-2.5 text-xs ${
                  chk.passed
                    ? "border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-100"
                    : "border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/25 text-rose-800 dark:text-rose-100"
                }`}
              >
                {chk.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" />
                )}
                <div>
                  <p className="font-semibold">{chk.label}</p>
                  <p className="mt-0.5 text-[11px] opacity-85">{chk.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Graduation Execution Form */}
      {!snapshot && (
        <section className="space-y-4 rounded-lg border border-edge bg-surface p-5">
          <div className="flex items-center gap-2">
            <Rocket className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-primary">
              Issue NTP &amp; Graduate to Operational Inventory
            </h2>
          </div>

          {!capabilities.canGraduateNtp ? (
            <div className="flex items-center gap-2 rounded-md border border-edge-strong bg-surface-input px-3.5 py-3 text-xs text-muted">
              <Lock className="h-4 w-4 text-faint" />
              Only <strong className="text-primary">ADMIN</strong> users can issue Stage 4B Notice
              to Proceed (NTP) and create an immutable Inventory Handoff Snapshot.
            </div>
          ) : (
            <form onSubmit={handleGraduate} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ntp-inv-id" className="block text-[11px] text-muted">
                    Operational Inventory Site ID
                  </label>
                  <input
                    id="ntp-inv-id"
                    type="text"
                    required
                    value={inventoryId}
                    onChange={(e) => setInventoryId(e.target.value)}
                    placeholder="VB-KE-NBO-002"
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-3 py-2 font-mono text-sm font-bold text-primary focus:border-emerald-500 focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-faint">
                    Auto-sequenced unique ID inserted into operational_sites_mirror.
                  </p>
                </div>

                <div>
                  <label htmlFor="ntp-notes" className="block text-[11px] text-muted">
                    NTP Issuance Notes (optional)
                  </label>
                  <textarea
                    id="ntp-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Mobilization conditions, handover contact, EPC start target..."
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-3 py-2 text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {readiness && readiness.sibling_candidates.length > 0 && (
                <label className="flex items-start gap-2 rounded-md border border-edge bg-surface-input p-3 text-primary">
                  <input
                    type="checkbox"
                    checked={moveSiblings}
                    onChange={(e) => setMoveSiblings(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-edge-strong text-emerald-500"
                  />
                  <span>
                    Move {readiness.sibling_candidates.length} sibling candidate(s) in this Search
                    Ring to <strong>RESERVE_BACKUP</strong>:{" "}
                    <span className="font-mono text-amber-900 dark:text-amber-300">
                      {readiness.sibling_candidates.map((s) => s.candidate_code).join(", ")}
                    </span>
                  </span>
                </label>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-edge pt-4">
                <p className="text-[11px] text-muted">
                  This action is <strong className="text-amber-900 dark:text-amber-300">irreversible</strong> and locks
                  the immutable snapshot payload.
                </p>
                <button
                  type="submit"
                  disabled={submitting || !readiness?.ready_for_ntp}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Rocket className="h-4 w-4" />
                  {submitting ? "Issuing NTP..." : "Graduate to Inventory (Issue NTP)"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
