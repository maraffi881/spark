import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  CircleDot,
  Map as MapIcon,
  MapPin,
  Satellite,
  ShieldCheck,
  Skull,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";
import { formatCurrency, maskLandlordPii, toNum } from "../lib/domain";
import type {
  MapGeoJsonResponse,
  MapLayerName,
  OrganizationResponse,
  SearchRingResponse,
  SiteCandidateResponse,
} from "../types/api";
import {
  CompletenessBar,
  DecisionTierPill,
  StageBadge,
  ViewerReadOnlyNotice,
} from "../components/common/Badges";
import { ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";
import { GisMap } from "../components/map/GisMap";
import type { BasemapStyle } from "../components/map/GisMap";

export function InvestorSummaryPage() {
  const { capabilities } = useAuth();
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [candidates, setCandidates] = useState<SiteCandidateResponse[]>([]);
  const [orgs, setOrgs] = useState<OrganizationResponse[]>([]);
  const [geojson, setGeojson] = useState<MapGeoJsonResponse | null>(null);
  const [basemap, setBasemap] = useState<BasemapStyle>("osm");
  const [showGraveyard, setShowGraveyard] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ringList, candList, orgList, geo] = await Promise.all([
        api.listSearchRings(),
        api.listCandidates({ include_graveyard: true }),
        api.listOrganizations(),
        api.getMapGeoJson(),
      ]);
      setRings(ringList);
      setCandidates(candList);
      setOrgs(orgList);
      setGeojson(geo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load investor summary");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const metrics = useMemo(() => {
    const activeRings = rings.filter((r) =>
      ["APPROVED", "SCOUTING", "SITE_LOCKED"].includes(r.status)
    );
    const proposedRings = rings.filter((r) => r.status === "PROPOSED");
    const graveyardLots = candidates.filter((c) => c.stage === "REJECTED_GRAVEYARD");
    const activeLots = candidates.filter((c) => c.stage !== "REJECTED_GRAVEYARD");
    const greenFinalists = activeLots.filter((c) => c.decision_tier === "GREEN");
    const amberBackups = activeLots.filter((c) => c.decision_tier === "AMBER");
    const greenAvgScore =
      greenFinalists.length > 0
        ? greenFinalists.reduce(
            (acc, c) => acc + (toNum(c.final_score) ?? toNum(c.provisional_score) ?? 0),
            0
          ) / greenFinalists.length
        : null;

    const liveStations =
      geojson?.features.filter(
        (f) =>
          f.properties.layer === "operational_sites" &&
          f.properties.operational_status === "LIVE"
      ) ?? [];
    const liveBays = liveStations.reduce(
      (acc, f) => acc + (Number(f.properties.charging_bays) || 0),
      0
    );

    const reasonCounts = new Map<string, number>();
    for (const lot of graveyardLots) {
      for (const code of lot.graveyard_reason_codes ?? []) {
        reasonCounts.set(code, (reasonCounts.get(code) ?? 0) + 1);
      }
    }
    const topGraveyardReasons = Array.from(reasonCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    return {
      activeRingsCount: activeRings.length,
      proposedRingsCount: proposedRings.length,
      totalRings: rings.length,
      totalScouted: candidates.length,
      activeLotsCount: activeLots.length,
      greenFinalistsCount: greenFinalists.length,
      greenAvgScore,
      amberBackupsCount: amberBackups.length,
      graveyardCount: graveyardLots.length,
      topGraveyardReasons,
      liveStationsCount: liveStations.length,
      liveBays,
    };
  }, [rings, candidates, geojson]);

  const orgById = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  const ringById = useMemo(() => new Map(rings.map((r) => [r.id, r])), [rings]);

  const topFinalists = useMemo(() => {
    return [...candidates]
      .filter((c) => c.stage !== "REJECTED_GRAVEYARD")
      .sort((a, b) => {
        const sa = toNum(a.final_score) ?? toNum(a.provisional_score) ?? -1;
        const sb = toNum(b.final_score) ?? toNum(b.provisional_score) ?? -1;
        return sb - sa;
      });
  }, [candidates]);

  const mapLayers: Record<MapLayerName, boolean> = {
    operational_sites: true,
    demand_leads: true,
    search_rings: true,
    active_candidates: true,
    graveyard_lots: showGraveyard,
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        <LoadingBlock rows={5} label="Loading investor summary" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
            Executive & Investor Expansion Brief
          </p>
          <h1 className="mt-0.5 text-xl font-bold text-white">
            Nairobi Rollout Pipeline Summary
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Real-time snapshot of validated Search Rings, scored e-bike hub finalists, avoided
            Graveyard risk, and 3-year site unit-economics readiness.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {capabilities.isViewer ? (
            <ViewerReadOnlyNotice />
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Switch role to VIEWER to preview masked Landlord PII
            </span>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadSummary()} />}

      {/* Executive KPI Cards */}
      <section aria-label="Key performance indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Search Rings</span>
            <CircleDot className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {metrics.activeRingsCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            +{metrics.proposedRingsCount} proposed ({metrics.totalRings} total)
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Scouted Lots</span>
            <MapPin className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {metrics.totalScouted}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {metrics.activeLotsCount} active · {metrics.amberBackupsCount} Amber backups
          </p>
        </div>

        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span>Green Finalists</span>
            <Award className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {metrics.greenFinalistsCount}
          </p>
          <p className="mt-1 font-mono text-[11px] text-emerald-300">
            {metrics.greenAvgScore !== null
              ? `Avg score ${metrics.greenAvgScore.toFixed(1)} / 100`
              : "≥ 80.0 threshold"}
          </p>
        </div>

        <div className="rounded-lg border border-rose-500/30 bg-rose-950/15 p-4">
          <div className="flex items-center justify-between text-xs text-rose-300">
            <span>Graveyard Saves</span>
            <Skull className="h-4 w-4 text-rose-400" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {metrics.graveyardCount}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-400">
            {metrics.topGraveyardReasons.length > 0
              ? `Top: ${metrics.topGraveyardReasons.map(([c]) => c).join(", ")}`
              : "Bad CapEx avoided pre-lease"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Live Pilot Footprint</span>
            <Zap className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {metrics.liveStationsCount}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            {metrics.liveBays} live charging bays synced
          </p>
        </div>
      </section>

      {/* Pipeline Coverage Map + Tier Distribution */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900/70 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Pipeline Coverage Map — Nairobi</h2>
              <p className="text-[11px] text-slate-400">
                Live stations, Search Rings, tiered finalists, and avoided Graveyard lots.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={showGraveyard}
                  onChange={(e) => setShowGraveyard(e.target.checked)}
                  className="accent-rose-500"
                />
                Graveyard
              </label>
              <div className="inline-flex overflow-hidden rounded border border-slate-700 bg-slate-950">
                <button
                  type="button"
                  onClick={() => setBasemap("osm")}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] ${
                    basemap === "osm" ? "bg-emerald-600 text-white" : "text-slate-300"
                  }`}
                >
                  <MapIcon className="h-3 w-3" />
                  OSM
                </button>
                <button
                  type="button"
                  onClick={() => setBasemap("satellite")}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] ${
                    basemap === "satellite" ? "bg-emerald-600 text-white" : "text-slate-300"
                  }`}
                >
                  <Satellite className="h-3 w-3" />
                  Sat
                </button>
              </div>
            </div>
          </div>

          <div className="h-[360px] w-full">
            <GisMap geojson={geojson} visibleLayers={mapLayers} basemap={basemap} mode="view" />
          </div>
        </section>

        {/* Funnel & Decision Tier Mix */}
        <section className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/70 p-4 lg:col-span-4">
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Quality & Risk Filter</h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                100-Point Rubric tier breakdown across scouted Nairobi plots.
              </p>
            </div>

            {(
              [
                {
                  label: "Green (≥80 Priority)",
                  count: candidates.filter(
                    (c) => c.stage !== "REJECTED_GRAVEYARD" && c.decision_tier === "GREEN"
                  ).length,
                  color: "bg-emerald-500",
                },
                {
                  label: "Amber (65–79 Backup)",
                  count: candidates.filter(
                    (c) => c.stage !== "REJECTED_GRAVEYARD" && c.decision_tier === "AMBER"
                  ).length,
                  color: "bg-amber-400",
                },
                {
                  label: "Unscored / In Intake",
                  count: candidates.filter(
                    (c) => c.stage !== "REJECTED_GRAVEYARD" && c.decision_tier === "UNSCORED"
                  ).length,
                  color: "bg-slate-400",
                },
                {
                  label: "Graveyard (Rejected / Saved)",
                  count: metrics.graveyardCount,
                  color: "bg-rose-500",
                },
              ] as const
            ).map((row) => {
              const pct =
                metrics.totalScouted > 0 ? Math.round((row.count / metrics.totalScouted) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{row.label}</span>
                    <span className="font-mono font-semibold text-white">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 rounded-md border border-slate-800 bg-slate-950 p-3 text-xs">
            <p className="font-semibold text-slate-200">Governance & Audit Readiness</p>
            <ul className="mt-1.5 space-y-1 text-[11px] text-slate-400">
              <li>• 7 mandatory Stage 0 hard knockouts enforced pre-LOI</li>
              <li>• 100% rubric completeness required prior to LOI / 4A Lock</li>
              <li>• Multi-candidate competition preserved inside every ring</li>
              <li>• Landlord PII masked automatically for Investor role</li>
            </ul>
          </div>
        </section>
      </div>

      {/* Top Finalists & Unit Economics Table (Landlord PII Masked for VIEWER) */}
      <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900/70">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Active Pipeline & 3-Year Unit Economics
            </h2>
            <p className="text-[11px] text-slate-400">
              {capabilities.isViewer
                ? "Landlord names, contacts, and parcel LR references are masked for Investor viewing."
                : "Executive table of active lots ordered by rubric score."}
            </p>
          </div>
          <Link to="/candidates" className="text-xs font-medium text-emerald-400 hover:underline">
            Full Pipeline →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/90 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5">Site Code & Location</th>
                <th className="px-4 py-2.5">Search Ring</th>
                <th className="px-4 py-2.5">Landlord</th>
                <th className="px-4 py-2.5">Stage</th>
                <th className="px-4 py-2.5">Score</th>
                <th className="px-4 py-2.5">Tier</th>
                <th className="px-4 py-2.5 text-right">3-Yr Cost Delta (USD / KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {topFinalists.map((c) => {
                const ring = ringById.get(c.search_ring_id);
                const org = c.landlord_org_id ? orgById.get(c.landlord_org_id) : null;
                const score = toNum(c.final_score) ?? toNum(c.provisional_score);
                const comp = toNum(c.score_completeness_pct) ?? 0;
                return (
                  <tr key={c.id} className="hover:bg-slate-900">
                    <td className="px-4 py-3">
                      <Link
                        to={`/candidates/${c.id}`}
                        className="font-mono font-bold text-emerald-400 hover:underline"
                      >
                        {c.candidate_code}
                      </Link>
                      <div className="text-white">{c.name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {ring?.ring_code ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {maskLandlordPii(org?.name, capabilities.isViewer, "Masked (Investor View)")}
                    </td>
                    <td className="px-4 py-3">
                      <StageBadge stage={c.stage} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-white tabular-nums">
                        {score !== null ? `${score.toFixed(1)}` : "—"}{" "}
                        <span className="text-[10px] font-normal text-slate-400">
                          ({Math.round(comp)}%)
                        </span>
                      </div>
                      <div className="mt-1">
                        <CompletenessBar pct={comp} tier={c.decision_tier} compact />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <DecisionTierPill tier={c.decision_tier} size="xs" />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <div className="font-semibold text-emerald-300">
                        {formatCurrency(c.cost_delta_3yr_usd, "USD")}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatCurrency(c.cost_delta_3yr_local, c.currency_code, true)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
