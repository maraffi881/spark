import { Link } from "react-router-dom";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  Loader2,
  Mic,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { LocalScoutSubmission, LocalSyncStatus } from "./db";

interface SyncQueueViewProps {
  items: LocalScoutSubmission[];
  isOnline: boolean;
  syncingAll: boolean;
  onSyncAll: () => Promise<void>;
  onRetryOne: (clientLocalId: string) => Promise<void>;
  onDeleteOne: (clientLocalId: string) => Promise<void>;
}

const STATUS_BADGE_MAP: Record<
  LocalSyncStatus,
  { label: string; cls: string }
> = {
  SAVED_OFFLINE: {
    label: "Saved Offline",
    cls: "border-amber-300 dark:border-amber-400/70 bg-amber-50 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200",
  },
  SYNCING: {
    label: "Syncing",
    cls: "border-sky-300 dark:border-sky-400/70 bg-sky-50 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200",
  },
  SYNCED: {
    label: "Synced",
    cls: "border-emerald-300 dark:border-emerald-400/70 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200",
  },
  FAILED: {
    label: "Retry Needed",
    cls: "border-rose-300 dark:border-rose-400/70 bg-rose-50 dark:bg-rose-500/25 text-rose-800 dark:text-rose-100",
  },
};

export function SyncQueueView({
  items,
  isOnline,
  syncingAll,
  onSyncAll,
  onRetryOne,
  onDeleteOne,
}: SyncQueueViewProps) {
  const savedOfflineCount = items.filter((i) => i.sync_status === "SAVED_OFFLINE").length;
  const syncingCount = items.filter((i) => i.sync_status === "SYNCING").length;
  const syncedCount = items.filter((i) => i.sync_status === "SYNCED").length;
  const failedCount = items.filter((i) => i.sync_status === "FAILED").length;
  const pendingCount = savedOfflineCount + failedCount;

  return (
    <div className="space-y-4">
      {/* Queue Status Strip */}
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-primary">Offline Sync Queue</h2>
            <p className="text-xs text-secondary">
              Stored safely in IndexedDB. Retries are idempotent by UUID.
            </p>
          </div>
          <button
            type="button"
            disabled={!isOnline || syncingAll || pendingCount === 0}
            onClick={() => void onSyncAll()}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-45"
          >
            {syncingAll ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Sync All ({pendingCount})
          </button>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          <div className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-surface-input py-2">
            <p className="font-mono text-lg font-extrabold text-amber-900 dark:text-amber-300">{savedOfflineCount}</p>
            <p className="text-[10px] font-bold uppercase text-secondary">Offline</p>
          </div>
          <div className="rounded-lg border border-sky-300 dark:border-sky-500/40 bg-surface-input py-2">
            <p className="font-mono text-lg font-extrabold text-sky-800 dark:text-sky-300">{syncingCount}</p>
            <p className="text-[10px] font-bold uppercase text-secondary">Syncing</p>
          </div>
          <div className="rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-surface-input py-2">
            <p className="font-mono text-lg font-extrabold text-emerald-800 dark:text-emerald-300">{syncedCount}</p>
            <p className="text-[10px] font-bold uppercase text-secondary">Synced</p>
          </div>
          <div className="rounded-lg border border-rose-300 dark:border-rose-500/40 bg-surface-input py-2">
            <p className="font-mono text-lg font-extrabold text-rose-800 dark:text-rose-300">{failedCount}</p>
            <p className="text-[10px] font-bold uppercase text-secondary">Retry</p>
          </div>
        </div>
      </section>

      {/* Queue List */}
      {items.length === 0 ? (
        <div
          role="status"
          className="rounded-xl border-2 border-dashed border-edge-strong bg-surface px-4 py-10 text-center"
        >
          <CloudOff className="mx-auto h-8 w-8 text-faint" />
          <p className="mt-2 text-sm font-bold text-primary">No submissions in local queue</p>
          <p className="mt-1 text-xs text-muted">
            Completed surveys appear here with offline persistence and sync status.
          </p>
        </div>
      ) : (
        <ul className="space-y-3" role="list">
          {items.map((item) => {
            const badge = STATUS_BADGE_MAP[item.sync_status];
            const photoCount = Object.keys(item.photos).length;
            return (
              <li
                key={item.client_local_id}
                className="rounded-xl border-2 border-edge-strong bg-surface p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-primary">
                      {item.site_name || "Unnamed Scout Pin"}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-secondary">
                      {item.search_ring_label ?? "Auto-assign nearest ring"}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badge.cls}`}
                  >
                    {item.sync_status === "SYNCING" && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {item.sync_status === "SYNCED" && <CheckCircle2 className="h-3 w-3" />}
                    {item.sync_status === "FAILED" && <AlertCircle className="h-3 w-3" />}
                    {badge.label}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-secondary">
                  <span className="rounded bg-surface-input px-2 py-0.5">
                    {item.lat.toFixed(4)}, {item.lng.toFixed(4)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-surface-input px-2 py-0.5">
                    <Camera className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                    {photoCount}/5 photos
                  </span>
                  {item.voice_note && (
                    <span className="inline-flex items-center gap-1 rounded bg-surface-input px-2 py-0.5">
                      <Mic className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                      {item.voice_note.duration_sec}s
                    </span>
                  )}
                  <span className="rounded bg-surface-input px-2 py-0.5 text-muted">
                    ID {item.client_local_id.slice(0, 8)}
                  </span>
                </div>

                {item.last_error && (
                  <p className="mt-2 rounded border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/60 px-2.5 py-1.5 text-xs text-rose-800 dark:text-rose-100">
                    {item.last_error}
                  </p>
                )}

                {item.sync_status === "SYNCED" && item.server_candidate_id && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-emerald-800 dark:text-emerald-200">
                      Draft {item.server_candidate_code}
                      {item.idempotent_replay ? " (idempotent replay)" : ""}
                    </span>
                    <Link
                      to={`/candidates/${item.server_candidate_id}`}
                      className="inline-flex items-center gap-1 font-bold text-emerald-800 dark:text-emerald-300 hover:underline"
                    >
                      Open Candidate
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-edge pt-2.5">
                  <span className="font-mono text-[10px] text-muted">
                    Captured {new Date(item.captured_offline_at).toLocaleString()}
                  </span>
                  <div className="flex items-center gap-2">
                    {(item.sync_status === "SAVED_OFFLINE" ||
                      item.sync_status === "FAILED") && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => void onRetryOne(item.client_local_id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-45"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteOne(item.client_local_id)}
                      aria-label={`Remove ${item.site_name || "submission"} from queue`}
                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-edge-strong bg-surface-input px-2.5 text-secondary hover:border-rose-500/50 hover:text-rose-800 dark:hover:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
