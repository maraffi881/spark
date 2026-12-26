import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  GitCompare,
  MapPin,
  RotateCcw,
  Skull,
  X,
  Zap,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  formatCurrency,
  formatDistance,
  formatShortDate,
  maskLandlordPii,
  toNum,
} from "../../lib/domain";
import type {
  OrganizationResponse,
  SearchRingResponse,
  SiteCandidateResponse,
} from "../../types/api";
import {
  CompletenessBar,
  DecisionTierPill,
  KnockoutStatusBadge,
  RingStatusBadge,
  StageBadge,
} from "../common/Badges";
import { ErrorBanner, LoadingBlock } from "../common/EmptyErrorState";
import { RejectModal } from "../common/RejectModal";
import { ReopenModal } from "../common/ReopenModal";
import type { MapSelection } from "./GisMap";

interface MapInspectorDrawerProps {
  selection: MapSelection | null;
  rings: SearchRingResponse[];
  organizations: OrganizationResponse[];
  onClose: () => void;
  onDataChanged: () => void;
}

export function MapInspectorDrawer({
  selection,
  rings,
  organizations,
  onClose,
  onDataChanged,
}: MapInspectorDrawerProps) {
  const { capabilities } = useAuth();
  const [ringDetail, setRingDetail] = useState<SearchRingResponse | null>(null);
  const [ringCandidates, setRingCandidates] = useState<SiteCandidateResponse[]>([]);
  const [candidateDetail, setCandidateDetail] = useState<SiteCandidateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);

  useEffect(() => {
    if (!selection) {
      setRingDetail(null);
      setRingCandidates([]);
      setCandidateDetail(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setError(null);

    if (selection.layer === "search_rings") {
      setLoading(true);
      setCandidateDetail(null);
      Promise.all([
        api.getSearchRing(selection.entityId),
        api.listCandidates({ search_ring_id: selection.entityId, include_graveyard: true }),
      ])
        .then(([ring, cands]) => {
          if (cancelled) return;
          setRingDetail(ring);
          setRingCandidates(cands);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load ring");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (
      selection.layer === "active_candidates" ||
      selection.layer === "graveyard_lots"
    ) {
      setLoading(true);
      setRingDetail(null);
      api
        .getCandidate(selection.entityId)
        .then((cand) => {
          if (!cancelled) setCandidateDetail(cand);
        })
        .catch((err) => {
          if (!cancelled)
            setError(err instanceof Error ? err.message : "Failed to load candidate");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setRingDetail(null);
      setCandidateDetail(null);
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [selection]);

  if (!selection) return null;

  const orgById = new Map(organizations.map((o) => [o.id, o]));

  const handleApproveRing = async () => {
    if (!ringDetail) return;
    setApproving(true);
    setError(null);
    try {
      const updated = await api.approveSearchRing(ringDetail.id);
      setRingDetail(updated);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve ring");
    } finally {
      setApproving(false);
    }
  };

  return (
    <aside
      aria-label="Map feature inspector"
      style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--modal-shadow)" }}
      className="absolute right-0 top-0 z-20 flex h-full w-full max-w-md flex-col border-l border-edge backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-edge px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          {selection.layer === "search_rings" && (
            <>
              <CircleDot className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Search Ring Inspector
            </>
          )}
          {selection.layer === "active_candidates" && (
            <>
              <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Candidate Lot Inspector
            </>
          )}
          {selection.layer === "graveyard_lots" && (
            <>
              <Skull className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              Graveyard Lot Inspector
            </>
          )}
          {selection.layer === "demand_leads" && (
            <>
              <Zap className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              Demand Lead Signal
            </>
          )}
          {selection.layer === "operational_sites" && (
            <>
              <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Operational Station (Mirror)
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="cursor-pointer rounded p-1 text-muted hover:bg-surface-hover hover:text-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {error && <ErrorBanner message={error} />}
        {loading && <LoadingBlock rows={4} label="Loading feature details" />}

        {/* SEARCH RING DETAIL */}
        {!loading && selection.layer === "search_rings" && ringDetail && (
          <>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {ringDetail.ring_code}
                </span>
                <RingStatusBadge status={ringDetail.status} />
              </div>
              <h2 className="mt-1 text-base font-bold text-primary">{ringDetail.name}</h2>
              <p className="text-xs text-muted">
                {ringDetail.city_county}, {ringDetail.country_code} · Priority P
                {ringDetail.priority_rank}
              </p>
            </div>

            {/* PostGIS Cannibalization Banner */}
            {ringDetail.cannibalization_check && (
              <div
                className={`rounded-md border p-3 text-xs ${
                  ringDetail.cannibalization_check.has_conflict
                    ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/40 dark:text-amber-200"
                    : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/30 dark:text-emerald-200"
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {ringDetail.cannibalization_check.has_conflict ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {ringDetail.cannibalization_check.has_conflict
                    ? "Cannibalization Overlap Detected"
                    : `Buffer Clear (≥ ${formatDistance(ringDetail.min_buffer_meters)})`}
                </div>
                <p className="mt-1 text-[11px] opacity-90">
                  Nearest live/building station:{" "}
                  <span className="font-mono font-semibold">
                    {formatDistance(ringDetail.cannibalization_check.nearest_live_site_m)}
                  </span>
                </p>
                {ringDetail.cannibalization_check.operational_site_conflicts.map((c) => (
                  <p key={c.inventory_site_id} className="mt-1 font-mono text-[11px]">
                    • Station {c.inventory_site_id} ({c.operational_status}):{" "}
                    {formatDistance(c.distance_m)}
                  </p>
                ))}
                {ringDetail.cannibalization_check.approved_ring_conflicts.map((c) => (
                  <p key={c.ring_id} className="mt-1 font-mono text-[11px]">
                    • Ring {c.ring_code} ({c.status}): {formatDistance(c.distance_m)}
                  </p>
                ))}
              </div>
            )}

            <dl className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                <dt className="text-[11px] text-muted">Ring Radius</dt>
                <dd className="mt-0.5 font-mono font-semibold text-primary">
                  {formatDistance(ringDetail.radius_meters)}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                <dt className="text-[11px] text-muted">Target Rent Cap</dt>
                <dd className="mt-0.5 font-mono font-semibold text-primary">
                  {formatCurrency(ringDetail.target_monthly_rent_cap, ringDetail.currency_code)}/mo
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                <dt className="text-[11px] text-muted">Center GPS</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-secondary">
                  {ringDetail.center_lat.toFixed(4)}, {ringDetail.center_lng.toFixed(4)}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                <dt className="text-[11px] text-muted">Linked Leads / Lots</dt>
                <dd className="mt-0.5 font-mono font-semibold text-primary">
                  {ringDetail.demand_lead_ids.length} leads · {ringCandidates.length} lots
                </dd>
              </div>
            </dl>

            {/* Actions */}
            <div className="flex flex-wrap gap-2">
              {capabilities.canApproveRing && ringDetail.status === "PROPOSED" && (
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => void handleApproveRing()}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {approving ? "Approving..." : "Approve Ring"}
                </button>
              )}
              <Link
                to={`/rings/${ringDetail.id}/compare`}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-edge-strong bg-surface px-3 py-2 text-xs font-semibold text-primary hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Compare Candidates
              </Link>
            </div>

            {/* Candidates in this ring */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Candidates in Ring ({ringCandidates.length})
              </h3>
              {ringCandidates.length === 0 ? (
                <p className="mt-2 text-xs text-faint">
                  No candidates scouted inside this ring yet.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {ringCandidates.map((c) => {
                    const score = toNum(c.final_score) ?? toNum(c.provisional_score);
                    return (
                      <li key={c.id}>
                        <Link
                          to={`/candidates/${c.id}`}
                          className="block rounded-lg border border-edge bg-surface p-2.5 transition hover:border-emerald-500/60 hover:bg-surface-hover"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-primary">
                              {c.candidate_code}
                            </span>
                            <DecisionTierPill tier={c.decision_tier} size="xs" />
                          </div>
                          <p className="mt-0.5 truncate text-xs text-secondary">{c.name}</p>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
                            <StageBadge stage={c.stage} />
                            <span className="font-mono font-semibold text-primary">
                              {score !== null ? `${score.toFixed(1)} pts` : "Unscored"}
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}

        {/* CANDIDATE / GRAVEYARD DETAIL */}
        {!loading &&
          (selection.layer === "active_candidates" || selection.layer === "graveyard_lots") &&
          candidateDetail && (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {candidateDetail.candidate_code}
                  </span>
                  <DecisionTierPill tier={candidateDetail.decision_tier} />
                </div>
                <h2 className="mt-1 text-base font-bold text-primary">{candidateDetail.name}</h2>
                {candidateDetail.address_description && (
                  <p className="mt-0.5 text-xs text-muted">
                    {candidateDetail.address_description}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StageBadge stage={candidateDetail.stage} />
                  <KnockoutStatusBadge status={candidateDetail.knockout_status} />
                  {candidateDetail.is_host_site_partner && (
                    <span className="rounded border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[10px] font-medium text-cyan-800 dark:border-cyan-500/35 dark:bg-cyan-500/10 dark:text-cyan-300">
                      Host Partner
                    </span>
                  )}
                </div>
              </div>

              {/* 50m Graveyard Warning Banner */}
              {candidateDetail.graveyard_warnings.length > 0 && (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-500/50 dark:bg-rose-950/50 dark:text-rose-200">
                  <div className="flex items-center gap-1.5 font-semibold text-rose-900 dark:text-rose-100">
                    <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                    50 m Graveyard Proximity Warning
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {candidateDetail.graveyard_warnings.map((w) => (
                      <div
                        key={w.candidate_id}
                        className="rounded bg-white/80 p-2 text-[11px] dark:bg-rose-950/60"
                      >
                        <div className="font-mono font-semibold text-primary">
                          {w.candidate_code} — {Math.round(w.distance_m)} m away
                        </div>
                        <div className="text-rose-700 dark:text-rose-300">
                          {w.graveyard_reason_codes.join(", ")} · {formatShortDate(w.rejected_at)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Graveyard Rejection Details */}
              {candidateDetail.stage === "REJECTED_GRAVEYARD" && (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs dark:border-rose-500/40 dark:bg-rose-950/35">
                  <div className="flex items-center justify-between font-semibold text-rose-900 dark:text-rose-200">
                    <span>Rejected to Graveyard</span>
                    <span className="font-mono text-[11px] text-rose-700 dark:text-rose-300">
                      {formatShortDate(candidateDetail.rejected_at)}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(candidateDetail.graveyard_reason_codes ?? []).map((code) => (
                      <span
                        key={code}
                        className="rounded border border-rose-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                  {candidateDetail.graveyard_notes && (
                    <p className="mt-2 text-secondary">{candidateDetail.graveyard_notes}</p>
                  )}
                </div>
              )}

              {/* Score Summary Card */}
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-[11px] uppercase tracking-wide text-muted">
                    {candidateDetail.final_score !== null ? "Final Score" : "Provisional Score"}
                  </span>
                  <span className="font-mono text-lg font-bold text-primary tabular-nums">
                    {toNum(candidateDetail.final_score) !== null
                      ? `${toNum(candidateDetail.final_score)!.toFixed(2)} / 100`
                      : toNum(candidateDetail.provisional_score) !== null
                        ? `${toNum(candidateDetail.provisional_score)!.toFixed(2)} / 100`
                        : "Unscored"}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <CompletenessBar
                    pct={toNum(candidateDetail.score_completeness_pct) ?? 0}
                    tier={candidateDetail.decision_tier}
                  />
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {Math.round(toNum(candidateDetail.score_completeness_pct) ?? 0)}%
                  </span>
                </div>
              </div>

              {/* Economics & Specs */}
              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                  <dt className="text-[11px] text-muted">3-Yr Cost Delta</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-primary">
                    {formatCurrency(
                      candidateDetail.cost_delta_3yr_local,
                      candidateDetail.currency_code,
                      true
                    )}
                  </dd>
                  <dd className="font-mono text-[10px] text-muted">
                    {formatCurrency(candidateDetail.cost_delta_3yr_usd, "USD")}
                  </dd>
                </div>
                <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                  <dt className="text-[11px] text-muted">Asking Rent / Area</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-primary">
                    {formatCurrency(
                      candidateDetail.asking_rent_monthly,
                      candidateDetail.currency_code
                    )}
                    /mo
                  </dd>
                  <dd className="font-mono text-[10px] text-muted">
                    {toNum(candidateDetail.usable_area_sqm) !== null
                      ? `${toNum(candidateDetail.usable_area_sqm)} m²`
                      : "Area TBD"}
                  </dd>
                </div>
                <div className="col-span-2 rounded-lg border border-edge bg-surface-subtle/60 p-2.5">
                  <dt className="text-[11px] text-muted">Landlord / Parcel LR</dt>
                  <dd className="mt-0.5 text-xs font-medium text-primary">
                    {maskLandlordPii(
                      candidateDetail.landlord_org_id
                        ? orgById.get(candidateDetail.landlord_org_id)?.name ?? "Assigned Org"
                        : null,
                      capabilities.isViewer
                    )}
                  </dd>
                  <dd className="font-mono text-[10px] text-muted">
                    LR:{" "}
                    {maskLandlordPii(
                      candidateDetail.parcel_lr_number,
                      capabilities.isViewer,
                      "Masked"
                    )}
                  </dd>
                </div>
              </dl>

              {/* CTA Buttons */}
              <div className="space-y-2 pt-1">
                <Link
                  to={`/candidates/${candidateDetail.id}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
                >
                  Open Candidate Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>

                {capabilities.canRejectOrReopen &&
                  candidateDetail.stage !== "REJECTED_GRAVEYARD" &&
                  candidateDetail.stage !== "GRADUATED_TO_INVENTORY" && (
                    <button
                      type="button"
                      onClick={() => setRejectOpen(true)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/70"
                    >
                      <Skull className="h-3.5 w-3.5" />
                      Move to Graveyard
                    </button>
                  )}

                {capabilities.canRejectOrReopen &&
                  candidateDetail.stage === "REJECTED_GRAVEYARD" && (
                    <button
                      type="button"
                      onClick={() => setReopenOpen(true)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reopen from Graveyard
                    </button>
                  )}
              </div>
            </>
          )}

        {/* DEMAND LEAD DETAIL */}
        {!loading && selection.layer === "demand_leads" && (
          <div className="space-y-3">
            <div>
              <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300">
                {String(selection.properties.source_type ?? "")}
              </span>
              <h2 className="mt-2 text-base font-bold text-primary">
                {String(selection.properties.title ?? "Demand Lead")}
              </h2>
              <p className="text-xs text-muted">
                {String(selection.properties.city_county ?? "")} · Status:{" "}
                {String(selection.properties.status ?? "")}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">08:00 Bikes</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-primary">
                  {String(selection.properties.bike_count_0800 ?? "—")}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">13:00 Bikes</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-primary">
                  {String(selection.properties.bike_count_1300 ?? "—")}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">18:00 Bikes</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-primary">
                  {String(selection.properties.bike_count_1800 ?? "—")}
                </dd>
              </div>
            </dl>
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs dark:border-sky-500/30 dark:bg-sky-950/30">
              <span className="text-secondary">Estimated Daily Riders: </span>
              <span className="font-mono text-sm font-bold text-sky-800 dark:text-sky-300">
                {String(selection.properties.estimated_daily_riders ?? "—")}
              </span>
            </div>
          </div>
        )}

        {/* OPERATIONAL SITE DETAIL */}
        {!loading && selection.layer === "operational_sites" && (
          <div className="space-y-3">
            <div>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300">
                {String(selection.properties.inventory_site_id ?? "")} ·{" "}
                {String(selection.properties.operational_status ?? "")}
              </span>
              <h2 className="mt-2 text-base font-bold text-primary">
                {String(selection.properties.name ?? "Operational Station")}
              </h2>
              <p className="text-xs text-muted">
                Read-only operational mirror synced from Site Inventory / OSS.
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">Bays</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-primary">
                  {String(selection.properties.charging_bays ?? "—")}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">Utilization</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  {selection.properties.avg_daily_utilization_pct !== null &&
                  selection.properties.avg_daily_utilization_pct !== undefined
                    ? `${selection.properties.avg_daily_utilization_pct}%`
                    : "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-edge bg-surface-subtle/60 p-2">
                <dt className="text-[10px] text-muted">Avg kWh/d</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-primary">
                  {String(selection.properties.avg_daily_kwh ?? "—")}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>

      <RejectModal
        open={rejectOpen}
        candidate={candidateDetail}
        onClose={() => setRejectOpen(false)}
        onRejected={(updated) => {
          setRejectOpen(false);
          setCandidateDetail(updated);
          onDataChanged();
        }}
      />

      <ReopenModal
        open={reopenOpen}
        candidate={candidateDetail}
        rings={rings}
        onClose={() => setReopenOpen(false)}
        onReopened={(updated) => {
          setReopenOpen(false);
          setCandidateDetail(updated);
          onDataChanged();
        }}
      />
    </aside>
  );
}
