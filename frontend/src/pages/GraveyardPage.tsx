import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, RefreshCw, RotateCcw, Skull } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";
import { formatCurrency, formatShortDate, toNum } from "../lib/domain";
import type { SearchRingResponse, SiteCandidateResponse } from "../types/api";
import { EmptyState, ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";
import { ReopenModal } from "../components/common/ReopenModal";

export function GraveyardPage() {
  const { capabilities } = useAuth();
  const [lots, setLots] = useState<SiteCandidateResponse[]>([]);
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [reasonFilter, setReasonFilter] = useState<string>("ALL");
  const [reopenTarget, setReopenTarget] = useState<SiteCandidateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rejected, ringList] = await Promise.all([
        api.listCandidates({ stage: "REJECTED_GRAVEYARD", include_graveyard: true }),
        api.listSearchRings(),
      ]);
      setLots(rejected);
      setRings(ringList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load graveyard lots");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const allReasons = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lot of lots) {
      for (const code of lot.graveyard_reason_codes ?? []) {
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [lots]);

  const filtered =
    reasonFilter === "ALL"
      ? lots
      : lots.filter((l) => (l.graveyard_reason_codes ?? []).includes(reasonFilter));

  const ringById = useMemo(() => new Map(rings.map((r) => [r.id, r])), [rings]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-rose-400">
            Institutional Memory & 50 m Proximity Guard
          </p>
          <h1 className="mt-0.5 text-xl font-bold text-white">Rejected / Graveyard Layer</h1>
          <p className="mt-1 text-xs text-slate-400">
            Disqualified plots remain geospatially pinned to trigger automatic 50 m proximity alerts
            for scouts, and can be reopened if transformer capacity or rent terms change.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Reason Code Filter Pills */}
      {allReasons.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReasonFilter("ALL")}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
              reasonFilter === "ALL"
                ? "border-rose-400 bg-rose-500/20 text-rose-200"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
            }`}
          >
            All Graveyard Lots ({lots.length})
          </button>
          {allReasons.map(([code, count]) => (
            <button
              key={code}
              type="button"
              onClick={() => setReasonFilter(code)}
              className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                reasonFilter === code
                  ? "border-rose-400 bg-rose-500/20 text-rose-200"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
              }`}
            >
              {code} ({count})
            </button>
          ))}
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <LoadingBlock rows={3} label="Loading graveyard lots" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Skull className="h-8 w-8" />}
          title="No rejected lots in Graveyard"
          description="Rejected plots with structured reason codes will appear here and on the Graveyard GIS layer."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((lot) => {
            const ring = ringById.get(lot.search_ring_id);
            return (
              <article
                key={lot.id}
                className="flex flex-col justify-between rounded-lg border border-rose-500/30 bg-slate-900/75 p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Skull className="h-4 w-4 text-rose-400" />
                        <Link
                          to={`/candidates/${lot.id}`}
                          className="font-mono text-xs font-bold text-rose-300 hover:underline"
                        >
                          {lot.candidate_code}
                        </Link>
                        {ring && (
                          <span className="font-mono text-[11px] text-slate-500">
                            · {ring.ring_code}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1 text-base font-semibold text-white">{lot.name}</h2>
                      <p className="text-xs text-slate-400">
                        {lot.address_description ?? "No address notes"}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {formatShortDate(lot.rejected_at)}
                    </span>
                  </div>

                  {/* Reason Code Pills */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(lot.graveyard_reason_codes ?? []).map((code) => (
                      <span
                        key={code}
                        className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200"
                      >
                        {code}
                      </span>
                    ))}
                  </div>

                  {lot.graveyard_notes && (
                    <p className="mt-3 rounded border border-slate-800 bg-slate-950/80 p-2.5 text-xs text-slate-300">
                      {lot.graveyard_notes}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-4 font-mono text-[11px] text-slate-400">
                    <span>
                      GPS: {lot.lat.toFixed(4)}, {lot.lng.toFixed(4)}
                    </span>
                    <span>
                      Area: {toNum(lot.usable_area_sqm) !== null ? `${lot.usable_area_sqm} m²` : "—"}
                    </span>
                    <span>
                      Asking: {formatCurrency(lot.asking_rent_monthly, lot.currency_code)}/mo
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                  <div className="flex gap-2">
                    <Link
                      to={`/?lat=${lot.lat}&lng=${lot.lng}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-emerald-500/50"
                    >
                      <MapPin className="h-3.5 w-3.5 text-rose-400" />
                      Show on Map
                    </Link>
                    <Link
                      to={`/candidates/${lot.id}`}
                      className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white"
                    >
                      Inspect Record
                    </Link>
                  </div>

                  {capabilities.canRejectOrReopen && (
                    <button
                      type="button"
                      onClick={() => setReopenTarget(lot)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/40 px-3 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/80"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reopen Lot
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ReopenModal
        open={Boolean(reopenTarget)}
        candidate={reopenTarget}
        rings={rings}
        onClose={() => setReopenTarget(null)}
        onReopened={() => {
          setReopenTarget(null);
          void loadData();
        }}
      />
    </div>
  );
}
