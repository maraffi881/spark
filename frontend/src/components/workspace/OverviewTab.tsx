import { useState } from "react";
import { Building2, Calculator, History, RefreshCw, Save, Sparkles } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  formatCurrency,
  formatDateTime,
  formatDistance,
  maskLandlordPii,
  toNum,
} from "../../lib/domain";
import type {
  AuditLogOut,
  OrganizationResponse,
  SiteCandidateResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";

interface OverviewTabProps {
  candidate: SiteCandidateResponse;
  landlord: OrganizationResponse | null;
  auditLogs: AuditLogOut[];
  onUpdated: (updated: SiteCandidateResponse) => void;
}

export function OverviewTab({
  candidate,
  landlord,
  auditLogs,
  onUpdated,
}: OverviewTabProps) {
  const { capabilities } = useAuth();
  const [usableArea, setUsableArea] = useState(
    toNum(candidate.usable_area_sqm)?.toString() ?? ""
  );
  const [askingRent, setAskingRent] = useState(
    toNum(candidate.asking_rent_monthly)?.toString() ?? ""
  );
  const [civilCapex, setCivilCapex] = useState(
    toNum(candidate.est_civil_capex_delta)?.toString() ?? ""
  );
  const [gridCapex, setGridCapex] = useState(
    toNum(candidate.est_grid_tiein_capex)?.toString() ?? ""
  );
  const [solarCapex, setSolarCapex] = useState(
    toNum(candidate.est_solar_bess_delta)?.toString() ?? ""
  );
  const [fxRate, setFxRate] = useState(toNum(candidate.fx_rate_to_usd)?.toString() ?? "129");
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleRunEnrichment = async () => {
    setEnriching(true);
    setEnrichError(null);
    try {
      const updated = await api.enrichCandidate(candidate.id);
      onUpdated(updated);
    } catch (err) {
      setEnrichError(err instanceof Error ? err.message : "Failed to run GIS enrichment");
    } finally {
      setEnriching(false);
    }
  };

  const handleSaveEconomics = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await api.updateCandidate(candidate.id, {
        usable_area_sqm: usableArea ? Number(usableArea) : null,
        asking_rent_monthly: askingRent ? Number(askingRent) : null,
        est_civil_capex_delta: civilCapex ? Number(civilCapex) : null,
        est_grid_tiein_capex: gridCapex ? Number(gridCapex) : null,
        est_solar_bess_delta: solarCapex ? Number(solarCapex) : null,
        fx_rate_to_usd: fxRate ? Number(fxRate) : null,
      });
      onUpdated(updated);
      setSavedNotice("Economics updated and 3-Year Cost Delta recalculated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update economics");
    } finally {
      setSaving(false);
    }
  };

  const breakdown = candidate.cost_delta_breakdown;
  const enrichment = candidate.auto_enrichment_json ?? {};
  const pvgis = enrichment.pvgis_kwh_m2_yr;
  const pvgisTilt = enrichment.pvgis_optimal_tilt_deg;
  const pvgisYield = enrichment.pvgis_pv_yield_kwh_kwp_yr;
  const nearbyPois = Array.isArray(enrichment.nearby_osm_pois)
    ? (enrichment.nearby_osm_pois as string[])
    : [];
  const poiCounts =
    enrichment.poi_counts_500m && typeof enrichment.poi_counts_500m === "object"
      ? (enrichment.poi_counts_500m as Record<string, number>)
      : null;
  const nearestLiveM =
    typeof enrichment.nearest_live_site_m === "number" ? enrichment.nearest_live_site_m : null;
  const nearestLiveSite =
    enrichment.nearest_live_site && typeof enrichment.nearest_live_site === "object"
      ? (enrichment.nearest_live_site as { name?: string; inventory_site_id?: string })
      : null;
  const enrichedAt =
    typeof enrichment.enriched_at === "string" ? enrichment.enriched_at : null;
  const sources =
    enrichment.sources && typeof enrichment.sources === "object"
      ? (enrichment.sources as Record<string, { status?: string; error?: string }>)
      : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: 3-Year Cost Delta & Economics Editor */}
      <div className="space-y-5 lg:col-span-7">
        <section className="rounded-lg border border-edge bg-surface p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-primary">
                3-Year Site Cost Delta Breakdown ({candidate.currency_code} & USD)
              </h2>
            </div>
            {breakdown && (
              <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[10px] text-secondary">
                FX: {toNum(breakdown.fx_rate_to_usd)?.toFixed(2)} {breakdown.currency_code}/USD
              </span>
            )}
          </div>

          {breakdown ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <span className="text-[10px] uppercase text-muted">36m Net Rent</span>
                <p className="mt-1 font-mono text-xs font-bold text-primary">
                  {formatCurrency(breakdown.rent_36m_local, breakdown.currency_code)}
                </p>
                <p className="text-[10px] text-faint">
                  {breakdown.rent_source === "LEASE_CONTRACT" ? "Lease terms" : "Asking rent"}
                  {breakdown.rent_free_grace_months > 0
                    ? ` · ${breakdown.rent_free_grace_months}m free`
                    : ""}
                </p>
              </div>
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <span className="text-[10px] uppercase text-muted">Extra Civil</span>
                <p className="mt-1 font-mono text-xs font-bold text-primary">
                  {formatCurrency(breakdown.extra_civil_capex, breakdown.currency_code)}
                </p>
              </div>
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <span className="text-[10px] uppercase text-muted">Grid Tie-In</span>
                <p className="mt-1 font-mono text-xs font-bold text-primary">
                  {formatCurrency(breakdown.grid_tiein_capex, breakdown.currency_code)}
                </p>
              </div>
              <div className="rounded border border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/25 p-2.5">
                <span className="text-[10px] uppercase text-emerald-800 dark:text-emerald-300">3-Yr Total Delta</span>
                <p className="mt-1 font-mono text-xs font-bold text-primary">
                  {formatCurrency(breakdown.cost_delta_3yr_local, breakdown.currency_code)}
                </p>
                <p className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(breakdown.cost_delta_3yr_usd, "USD")}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted">
              Enter asking rent and CapEx estimates to compute the 3-Year Cost Delta.
            </p>
          )}

          {/* Editable Economics Form (Hidden for VIEWER) */}
          {capabilities.canWritePipeline && (
            <form onSubmit={handleSaveEconomics} className="mt-4 space-y-3 border-t border-edge pt-4">
              {error && <ErrorBanner message={error} />}
              {savedNotice && (
                <div className="rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
                  {savedNotice}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="econ-rent" className="block text-[11px] text-muted">
                    Asking Rent ({candidate.currency_code}/mo)
                  </label>
                  <input
                    id="econ-rent"
                    type="number"
                    min={0}
                    value={askingRent}
                    onChange={(e) => setAskingRent(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="econ-civil" className="block text-[11px] text-muted">
                    Civil CapEx Delta ({candidate.currency_code})
                  </label>
                  <input
                    id="econ-civil"
                    type="number"
                    min={0}
                    value={civilCapex}
                    onChange={(e) => setCivilCapex(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="econ-grid" className="block text-[11px] text-muted">
                    Grid Tie-In CapEx ({candidate.currency_code})
                  </label>
                  <input
                    id="econ-grid"
                    type="number"
                    min={0}
                    value={gridCapex}
                    onChange={(e) => setGridCapex(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="econ-solar" className="block text-[11px] text-muted">
                    Solar/BESS Delta ({candidate.currency_code})
                  </label>
                  <input
                    id="econ-solar"
                    type="number"
                    min={0}
                    value={solarCapex}
                    onChange={(e) => setSolarCapex(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="econ-area" className="block text-[11px] text-muted">
                    Usable Area (m²)
                  </label>
                  <input
                    id="econ-area"
                    type="number"
                    min={0}
                    value={usableArea}
                    onChange={(e) => setUsableArea(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="econ-fx" className="block text-[11px] text-muted">
                    FX ({candidate.currency_code} / USD)
                  </label>
                  <input
                    id="econ-fx"
                    type="number"
                    step="0.01"
                    min={1}
                    value={fxRate}
                    onChange={(e) => setFxRate(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Recalculating..." : "Save & Recalculate 3-Yr Cost"}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Auto-Enrichment Panel */}
        <section className="rounded-lg border border-edge bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-700 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-primary">Spatial & Solar Auto-Enrichment</h2>
            </div>
            {!capabilities.isViewer && (
              <button
                type="button"
                disabled={enriching}
                onClick={() => void handleRunEnrichment()}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${enriching ? "animate-spin" : ""}`} />
                {enriching ? "Enriching GIS..." : "Re-run GIS Enrichment"}
              </button>
            )}
          </div>

          {enrichError && (
            <div className="mt-3">
              <ErrorBanner message={enrichError} />
            </div>
          )}

          <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded border border-edge bg-surface-input p-2.5">
              <dt className="text-[10px] uppercase text-muted">PVGIS Irradiance</dt>
              <dd className="mt-1 font-mono text-sm font-bold text-amber-900 dark:text-amber-300">
                {typeof pvgis === "number" ? `${pvgis} kWh/m²/yr` : "Not enriched yet"}
              </dd>
              {(typeof pvgisTilt === "number" || typeof pvgisYield === "number") && (
                <p className="mt-0.5 font-mono text-[10px] text-muted">
                  {typeof pvgisTilt === "number" ? `Tilt ${pvgisTilt}°` : ""}
                  {typeof pvgisTilt === "number" && typeof pvgisYield === "number" ? " · " : ""}
                  {typeof pvgisYield === "number" ? `${pvgisYield} kWh/kWp` : ""}
                </p>
              )}
            </div>
            <div className="rounded border border-edge bg-surface-input p-2.5">
              <dt className="text-[10px] uppercase text-muted">Nearest Live Station</dt>
              <dd className="mt-1 font-mono text-sm font-bold text-primary">
                {formatDistance(nearestLiveM)}
              </dd>
              {nearestLiveSite?.inventory_site_id && (
                <p className="mt-0.5 truncate text-[10px] text-muted">
                  {nearestLiveSite.inventory_site_id}
                </p>
              )}
            </div>
            <div className="rounded border border-edge bg-surface-input p-2.5">
              <dt className="text-[10px] uppercase text-muted">Coordinates (WGS84)</dt>
              <dd className="mt-1 font-mono text-xs text-primary">
                {candidate.lat.toFixed(5)}, {candidate.lng.toFixed(5)}
              </dd>
              {enrichedAt && (
                <p className="mt-0.5 font-mono text-[10px] text-faint">
                  Enriched {formatDateTime(enrichedAt)}
                </p>
              )}
            </div>
          </dl>

          {poiCounts && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-muted">OSM POIs (500 m):</span>
              <span className="rounded bg-surface-input px-2 py-0.5 font-mono text-primary">
                Markets: {poiCounts.market ?? 0}
              </span>
              <span className="rounded bg-surface-input px-2 py-0.5 font-mono text-primary">
                Fuel: {poiCounts.fuel_station ?? 0}
              </span>
              <span className="rounded bg-surface-input px-2 py-0.5 font-mono text-primary">
                Transit: {poiCounts.transit_stop ?? 0}
              </span>
              <span className="rounded bg-surface-input px-2 py-0.5 font-mono text-primary">
                Hospitals: {poiCounts.hospital ?? 0}
              </span>
            </div>
          )}

          {nearbyPois.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted">Nearby POIs:</span>
              {nearbyPois.map((poi) => (
                <span
                  key={poi}
                  className="rounded border border-edge-strong bg-surface-input px-2 py-0.5 text-[11px] text-secondary"
                >
                  {poi}
                </span>
              ))}
            </div>
          )}

          {sources && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-edge pt-2.5 text-[10px]">
              <span className="uppercase tracking-wider text-faint">Sources:</span>
              {(["pvgis", "osm_overpass", "postgis"] as const).map((key) => {
                const st = sources[key]?.status ?? "unknown";
                const ok = st === "ok";
                return (
                  <span
                    key={key}
                    title={sources[key]?.error}
                    className={`rounded px-1.5 py-0.5 font-mono uppercase ${
                      ok
                        ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                        : "bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300"
                    }`}
                  >
                    {key}: {st}
                  </span>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Right: Landlord & Audit Log */}
      <div className="space-y-5 lg:col-span-5">
        <section className="rounded-lg border border-edge bg-surface p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-primary">Landlord & Parcel Profile</h2>
            </div>
            {capabilities.isViewer && (
              <span className="rounded border border-sky-300 dark:border-sky-500/35 bg-sky-50 dark:bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-800 dark:text-sky-300">
                PII Masked
              </span>
            )}
          </div>

          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-2 border-b border-edge pb-1.5">
              <dt className="text-muted">Organization / Owner</dt>
              <dd className="font-medium text-primary">
                {maskLandlordPii(landlord?.name, capabilities.isViewer)}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-edge pb-1.5">
              <dt className="text-muted">Contact Person</dt>
              <dd className="text-primary">
                {maskLandlordPii(landlord?.primary_contact_name, capabilities.isViewer, "Masked")}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-edge pb-1.5">
              <dt className="text-muted">Phone / Email</dt>
              <dd className="font-mono text-secondary">
                {maskLandlordPii(
                  landlord?.primary_phone_e164 ?? landlord?.primary_email,
                  capabilities.isViewer,
                  "••••••••••"
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-edge pb-1.5">
              <dt className="text-muted">Parcel LR Number</dt>
              <dd className="font-mono text-primary">
                {maskLandlordPii(candidate.parcel_lr_number, capabilities.isViewer, "Masked")}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">KYC Status</dt>
              <dd className="font-mono text-emerald-800 dark:text-emerald-300">{landlord?.kyc_status ?? "UNVERIFIED"}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-edge bg-surface p-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-muted" />
            <h2 className="text-sm font-semibold text-primary">Immutable Audit Log</h2>
          </div>
          {auditLogs.length === 0 ? (
            <p className="mt-3 text-xs text-faint">No audit entries recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {auditLogs.slice(0, 8).map((log) => (
                <li
                  key={log.id}
                  className="rounded border border-edge bg-surface-subtle px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {log.action}
                    </span>
                    <span className="font-mono text-[10px] text-faint">
                      {formatDateTime(log.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted">Actor: {log.actor_type}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
