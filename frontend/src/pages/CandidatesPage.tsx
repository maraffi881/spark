import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  GitBranch,
  LayoutGrid,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Table as TableIcon,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";
import { formatCurrency, LINEAR_STAGES, toNum } from "../lib/domain";
import type {
  CandidateStage,
  DecisionTier,
  SearchRingResponse,
  SiteCandidateResponse,
} from "../types/api";
import {
  CompletenessBar,
  DecisionTierPill,
  KnockoutStatusBadge,
  StageBadge,
} from "../components/common/Badges";
import { EmptyState, ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";

export function CandidatesPage() {
  const { capabilities } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [candidates, setCandidates] = useState<SiteCandidateResponse[]>([]);
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"table" | "board">("table");
  const [ringFilter, setRingFilter] = useState(searchParams.get("ring") ?? "ALL");
  const [tierFilter, setTierFilter] = useState<DecisionTier | "ALL">("ALL");
  const [stageFilter, setStageFilter] = useState<CandidateStage | "ALL">("ALL");
  const [query, setQuery] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cands, ringList] = await Promise.all([
        api.listCandidates({ include_graveyard: false }),
        api.listSearchRings(),
      ]);
      setCandidates(cands);
      setRings(ringList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load candidates pipeline");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const ringById = useMemo(() => new Map(rings.map((r) => [r.id, r])), [rings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((c) => {
      if (ringFilter !== "ALL" && c.search_ring_id !== ringFilter) return false;
      if (tierFilter !== "ALL" && c.decision_tier !== tierFilter) return false;
      if (stageFilter !== "ALL" && c.stage !== stageFilter) return false;
      if (
        q &&
        !c.candidate_code.toLowerCase().includes(q) &&
        !c.name.toLowerCase().includes(q) &&
        !(c.address_description ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [candidates, ringFilter, tierFilter, stageFilter, query]);

  const handleRingChange = (val: string) => {
    setRingFilter(val);
    if (val === "ALL") {
      searchParams.delete("ring");
    } else {
      searchParams.set("ring", val);
    }
    setSearchParams(searchParams, { replace: true });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-edge pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
            Stage 3–4 Acquisition Funnel
          </p>
          <h1 className="mt-0.5 text-xl font-bold text-primary">Active Candidates Pipeline</h1>
          <p className="mt-1 text-xs text-muted">
            Score, clear knockouts, compare 3-year site economics, and advance finalists through
            LOI, 4A Site Lock, and 4B RTB/NTP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-edge-strong bg-surface">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${
                viewMode === "table"
                  ? "bg-emerald-600 text-white"
                  : "text-secondary hover:bg-surface-hover"
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${
                viewMode === "board"
                  ? "bg-emerald-600 text-white"
                  : "text-secondary hover:bg-surface-hover"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Funnel
            </button>
          </div>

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
              to="/?mode=drop_pin"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Drop Pin on Map
            </Link>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-edge bg-surface p-3 shadow-xs dark:shadow-none">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search candidates"
            placeholder="Search by code, plot name, or street..."
            className="w-full rounded-md border border-edge-strong bg-surface-input py-1.5 pl-8 pr-3 text-xs text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by Search Ring"
          value={ringFilter}
          onChange={(e) => handleRingChange(e.target.value)}
          className="rounded-md border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
        >
          <option value="ALL">All Search Rings</option>
          {rings.map((r) => (
            <option key={r.id} value={r.id}>
              {r.ring_code} — {r.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by Decision Tier"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as DecisionTier | "ALL")}
          className="rounded-md border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
        >
          <option value="ALL">All Tiers</option>
          <option value="GREEN">Green (≥80)</option>
          <option value="AMBER">Amber (65–79)</option>
          <option value="RED">Red (&lt;65)</option>
          <option value="UNSCORED">Unscored</option>
        </select>

        <select
          aria-label="Filter by Stage"
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as CandidateStage | "ALL")}
          className="rounded-md border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
        >
          <option value="ALL">All Active Stages</option>
          {LINEAR_STAGES.map((s) => (
            <option key={s.stage} value={s.stage}>
              {s.label}
            </option>
          ))}
          <option value="RESERVE_BACKUP">Reserve Backup</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <LoadingBlock rows={5} label="Loading active candidates" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<GitBranch className="h-8 w-8" />}
          title="No active candidates match your filters"
          description="Try clearing filters or drop a new candidate pin on the GIS Map."
        />
      ) : viewMode === "table" ? (
        <div className="overflow-x-auto rounded-xl border border-edge bg-surface shadow-xs dark:shadow-none">
          <table className="w-full min-w-[880px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-edge bg-surface-subtle text-[11px] uppercase tracking-wider text-muted">
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Ring</th>
                <th className="px-4 py-3">Stage & KO</th>
                <th className="px-4 py-3">Score & Completeness</th>
                <th className="px-4 py-3">Tier</th>
                <th className="px-4 py-3">3-Yr Cost Delta</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {filtered.map((c) => {
                const ring = ringById.get(c.search_ring_id);
                const score = toNum(c.final_score) ?? toNum(c.provisional_score);
                const comp = toNum(c.score_completeness_pct) ?? 0;
                return (
                  <tr key={c.id} className="transition hover:bg-surface-hover">
                    <td className="px-4 py-3">
                      <Link
                        to={`/candidates/${c.id}`}
                        className="font-mono text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        {c.candidate_code}
                      </Link>
                      <div className="mt-0.5 font-medium text-primary">{c.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {toNum(c.usable_area_sqm) !== null
                          ? `${toNum(c.usable_area_sqm)} m²`
                          : "Area TBD"}
                        {c.is_host_site_partner ? " · Host Partner" : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-primary">{ring?.ring_code ?? "—"}</span>
                      <div className="max-w-[140px] truncate text-[11px] text-muted">
                        {ring?.name}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StageBadge stage={c.stage} />
                        <KnockoutStatusBadge status={c.knockout_status} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-sm font-bold text-primary">
                          {score !== null ? score.toFixed(1) : "—"}
                        </span>
                        <span className="text-[10px] text-muted">
                          {c.final_score !== null ? "Final" : "Prov."} · {Math.round(comp)}%
                        </span>
                      </div>
                      <div className="mt-1">
                        <CompletenessBar pct={comp} tier={c.decision_tier} compact />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <DecisionTierPill tier={c.decision_tier} />
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      <div className="font-semibold text-primary">
                        {formatCurrency(c.cost_delta_3yr_local, c.currency_code, true)}
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(c.cost_delta_3yr_usd, "USD")}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/?lat=${c.lat}&lng=${c.lng}`}
                          title="Locate on Map"
                          className="rounded border border-edge-strong bg-surface-input p-1.5 text-muted hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                        </Link>
                        <Link
                          to={`/candidates/${c.id}`}
                          className="rounded-md border border-edge bg-surface-subtle px-2.5 py-1.5 text-xs font-semibold text-primary transition hover:border-emerald-600 hover:bg-emerald-600 hover:text-white"
                        >
                          Workspace →
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Funnel / Stage Board View */
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {LINEAR_STAGES.slice(0, 8).map((st) => {
            const colItems = filtered.filter((c) => c.stage === st.stage);
            return (
              <div
                key={st.stage}
                className="flex flex-col rounded-xl border border-edge bg-surface shadow-xs dark:shadow-none"
              >
                <div className="flex items-center justify-between border-b border-edge bg-surface-subtle/60 px-3 py-2.5">
                  <span className="text-xs font-semibold text-primary">{st.label}</span>
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary ring-1 ring-inset ring-edge">
                    {colItems.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 p-2.5">
                  {colItems.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-faint">No lots</p>
                  ) : (
                    colItems.map((c) => {
                      const score = toNum(c.final_score) ?? toNum(c.provisional_score);
                      return (
                        <Link
                          key={c.id}
                          to={`/candidates/${c.id}`}
                          className="block rounded-lg border border-edge bg-surface-input p-2.5 transition hover:border-emerald-500/60 hover:bg-surface-hover"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                              {c.candidate_code}
                            </span>
                            <DecisionTierPill tier={c.decision_tier} size="xs" />
                          </div>
                          <p className="mt-1 text-xs font-medium text-primary">{c.name}</p>
                          <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-muted">
                            <span>{score !== null ? `${score.toFixed(1)} pts` : "Unscored"}</span>
                            <span>{formatCurrency(c.cost_delta_3yr_usd, "USD")}</span>
                          </div>
                        </Link>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
