import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  CircleDot,
  FlaskConical,
  GitCompare,
  MapPin,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useMode } from "../context/ModeContext";
import { api } from "../lib/api";
import { formatCurrency, formatDistance } from "../lib/domain";
import type { DemandLeadResponse, SearchRingResponse, SearchRingStatus } from "../types/api";
import { RingStatusBadge } from "../components/common/Badges";
import { EmptyState, ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";

export function SearchRingsPage() {
  const { capabilities } = useAuth();
  const { isPlayground, setMode } = useMode();
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [leads, setLeads] = useState<DemandLeadResponse[]>([]);
  const [statusFilter, setStatusFilter] = useState<SearchRingStatus | "ALL">("ALL");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ringList, leadList] = await Promise.all([
        api.listSearchRings(),
        api.listDemandLeads(),
      ]);
      setRings(ringList);
      setLeads(leadList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load search rings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApprove = async (ringId: string) => {
    setApprovingId(ringId);
    setError(null);
    try {
      const updated = await api.approveSearchRing(ringId);
      setRings((prev) => prev.map((r) => (r.id === ringId ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve search ring");
    } finally {
      setApprovingId(null);
    }
  };

  const filteredRings =
    statusFilter === "ALL" ? rings : rings.filter((r) => r.status === statusFilter);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-edge pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
            Stage 1–2 Discovery
          </p>
          <h1 className="mt-0.5 text-xl font-bold text-primary">Search Rings & Demand Leads</h1>
          <p className="mt-1 text-xs text-muted">
            Two-level TowerCo acquisition hierarchy: validate demand clusters, approve non-overlapping
            Search Rings, then compete 3–5 candidate lots per ring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-edge-strong bg-surface px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {capabilities.canDropCandidate && (
            <Link
              to="/?mode=create_lead"
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
            >
              <Users className="h-3.5 w-3.5" />
              Log Demand Lead
            </Link>
          )}
          {capabilities.canCreateRing && (
            <Link
              to="/?mode=create_ring"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Ring on Map
            </Link>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

      {/* Status Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          ["ALL", "PROPOSED", "APPROVED", "SCOUTING", "SITE_LOCKED", "FULFILLED"] as const
        ).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              statusFilter === st
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/60 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "border-edge bg-surface text-muted hover:bg-surface-hover hover:text-primary"
            }`}
          >
            {st === "ALL" ? `All Rings (${rings.length})` : st.replace("_", " ")}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock rows={4} label="Loading search rings" />
      ) : filteredRings.length === 0 ? (
        <EmptyState
          icon={<CircleDot className="h-8 w-8" />}
          title={
            rings.length === 0 && !isPlayground
              ? "No Search Rings in Live workspace yet"
              : "No Search Rings match this filter"
          }
          description={
            rings.length === 0 && !isPlayground
              ? "Log a Demand Lead and draw your first Search Ring on the GIS Map, or switch to Playground Mode to explore sample rings."
              : "Create a Search Ring on the GIS Map or adjust the status filter."
          }
          action={
            rings.length === 0 && !isPlayground ? (
              <div className="flex flex-wrap justify-center gap-2">
                {capabilities.canCreateRing && (
                  <Link
                    to="/?mode=create_ring"
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create First Ring
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setMode("playground")}
                  className="accent-violet-soft inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  Try Playground Mode
                </button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredRings.map((ring) => (
            <article
              key={ring.id}
              className="flex flex-col justify-between rounded-xl border border-edge bg-surface p-4 shadow-xs dark:shadow-none"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        {ring.ring_code}
                      </span>
                      <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                        P{ring.priority_rank}
                      </span>
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-primary">{ring.name}</h2>
                    <p className="text-xs text-muted">
                      {ring.city_county}, {ring.country_code} · GPS {ring.center_lat.toFixed(4)},{" "}
                      {ring.center_lng.toFixed(4)}
                    </p>
                  </div>
                  <RingStatusBadge status={ring.status} />
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                    <dt className="text-[10px] text-muted">Radius</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-primary">
                      {formatDistance(ring.radius_meters)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                    <dt className="text-[10px] text-muted">Nearest Live</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                      {formatDistance(ring.nearest_live_site_m)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                    <dt className="text-[10px] text-muted">Rent Cap</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-primary">
                      {formatCurrency(ring.target_monthly_rent_cap, ring.currency_code, true)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                    <dt className="text-[10px] text-muted">Candidates</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-primary">
                      {ring.candidate_count} lots
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3">
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/?lat=${ring.center_lat}&lng=${ring.center_lng}`}
                    className="inline-flex items-center gap-1 rounded border border-edge-strong bg-surface-input px-2.5 py-1 text-xs font-medium text-secondary hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300"
                  >
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Map
                  </Link>
                  <Link
                    to={`/rings/${ring.id}/compare`}
                    className="inline-flex items-center gap-1 rounded border border-edge-strong bg-surface-input px-2.5 py-1 text-xs font-medium text-secondary hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300"
                  >
                    <GitCompare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    Compare ({ring.candidate_count})
                  </Link>
                  <Link
                    to={`/candidates?ring=${ring.id}`}
                    className="inline-flex items-center gap-1 rounded border border-edge-strong bg-surface-input px-2.5 py-1 text-xs font-medium text-secondary hover:text-primary"
                  >
                    View Lots →
                  </Link>
                </div>

                {capabilities.canApproveRing && ring.status === "PROPOSED" && (
                  <button
                    type="button"
                    disabled={approvingId === ring.id}
                    onClick={() => void handleApprove(ring.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {approvingId === ring.id ? "Approving..." : "Approve Ring"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Demand Leads Section */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-primary">
              Geospatial Demand Leads ({leads.length})
            </h2>
          </div>
          {capabilities.canDropCandidate && (
            <Link
              to="/?mode=create_lead"
              className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              + Log lead on map
            </Link>
          )}
        </div>

        {leads.length === 0 ? (
          <div className="rounded-xl border border-edge bg-surface px-4 py-6 text-center text-xs text-muted">
            No geospatial demand leads logged yet. Use{" "}
            <Link to="/?mode=create_lead" className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
              Log Demand Lead
            </Link>{" "}
            on the map to capture boda-boda stages, markets, or delivery hubs.
          </div>
        ) : (
        <div className="overflow-x-auto rounded-xl border border-edge bg-surface shadow-xs dark:shadow-none">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
                <th className="px-4 py-2.5">Demand Cluster</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Timed Bike Counts (08 / 13 / 18)</th>
                <th className="px-4 py-2.5">Est. Daily Riders</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {leads.map((lead) => (
                <tr key={lead.id} className="hover:bg-surface-hover">
                  <td className="px-4 py-3">
                    <div className="font-medium text-primary">{lead.title}</div>
                    {lead.interview_notes && (
                      <div className="mt-0.5 max-w-md truncate text-[11px] text-muted">
                        {lead.interview_notes}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-sky-700 dark:text-sky-300">
                    {lead.source_type}
                  </td>
                  <td className="px-4 py-3 font-mono text-secondary tabular-nums">
                    {lead.bike_count_0800 ?? "—"} / {lead.bike_count_1300 ?? "—"} /{" "}
                    {lead.bike_count_1800 ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {lead.estimated_daily_riders ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded border border-edge bg-surface-subtle px-2 py-0.5 font-mono text-[10px] text-secondary">
                      {lead.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {lead.lat !== null && lead.lng !== null && (
                      <Link
                        to={`/?lat=${lead.lat}&lng=${lead.lng}`}
                        className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Locate →
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>
    </div>
  );
}
