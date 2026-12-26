import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Save, Wrench, Zap } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  SOIL_TYPE_LABELS,
  TSS_STATUS_LABELS,
  formatCurrency,
  formatShortDate,
  toNum,
} from "../../lib/domain";
import type {
  SiteCandidateResponse,
  SiteMediaResponse,
  SoilType,
  TechnicalSiteSurveyResponse,
  TssStatus,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";
import { DocumentVaultTab } from "./DocumentVaultTab";

interface TssTabProps {
  candidate: SiteCandidateResponse;
  tss: TechnicalSiteSurveyResponse | null;
  media: SiteMediaResponse[];
  onSaved: (updated: TechnicalSiteSurveyResponse) => Promise<void> | void;
  onMediaChanged: () => Promise<void> | void;
}

const SOIL_TYPES: SoilType[] = [
  "PAVED",
  "COMPACTED_MURRAM",
  "RED_SOIL",
  "ROCKY",
  "BLACK_COTTON",
];
const TSS_STATUSES: TssStatus[] = [
  "SCHEDULED",
  "IN_PROGRESS",
  "SUBMITTED",
  "APPROVED",
  "FAILED_TECHNICAL",
];

function statusPillClasses(status: TssStatus): string {
  switch (status) {
    case "APPROVED":
      return "border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
    case "FAILED_TECHNICAL":
      return "border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300";
    case "SUBMITTED":
      return "border-sky-300 dark:border-sky-500/45 bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300";
    default:
      return "border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300";
  }
}

export function TssTab({
  candidate,
  tss,
  media,
  onSaved,
  onMediaChanged,
}: TssTabProps) {
  const { capabilities } = useAuth();
  const isGraduated = candidate.stage === "GRADUATED_TO_INVENTORY";
  const canEdit = capabilities.canEditTss && !isGraduated;

  const [surveyDate, setSurveyDate] = useState("");
  const [tssStatus, setTssStatus] = useState<TssStatus>("SCHEDULED");
  const [transformerId, setTransformerId] = useState("");
  const [distance3ph, setDistance3ph] = useState("");
  const [headroomKva, setHeadroomKva] = useState("");
  const [soilType, setSoilType] = useState<SoilType | "">("");
  const [drainagePlan, setDrainagePlan] = useState("");
  const [chargingBays, setChargingBays] = useState("");
  const [solarKwp, setSolarKwp] = useState("");
  const [bessKwh, setBessKwh] = useState("");

  const [cafeSqm, setCafeSqm] = useState("");
  const [repairSqm, setRepairSqm] = useState("");
  const [showerSqm, setShowerSqm] = useState("");
  const [restroomSqm, setRestroomSqm] = useState("");

  const [capexCivil, setCapexCivil] = useState("");
  const [capexGrid, setCapexGrid] = useState("");
  const [capexSolar, setCapexSolar] = useState("");
  const [applySolarDelta, setApplySolarDelta] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSurveyDate(tss?.survey_date ?? "");
    setTssStatus(tss?.tss_status ?? "SCHEDULED");
    setTransformerId(tss?.kplc_transformer_id ?? "");
    setDistance3ph(tss?.distance_to_3phase_m?.toString() ?? "");
    setHeadroomKva(toNum(tss?.transformer_headroom_kva)?.toString() ?? "");
    setSoilType(tss?.soil_type ?? "");
    setDrainagePlan(tss?.drainage_plan ?? "");
    setChargingBays(tss?.planned_charging_bays?.toString() ?? "");
    setSolarKwp(toNum(tss?.planned_solar_kwp)?.toString() ?? "");
    setBessKwh(toNum(tss?.planned_bess_kwh)?.toString() ?? "");

    const stalls = tss?.ecosystem_stalls_json ?? {};
    setCafeSqm(stalls.cafe_sqm != null ? String(stalls.cafe_sqm) : "");
    setRepairSqm(stalls.repair_sqm != null ? String(stalls.repair_sqm) : "");
    // Support legacy combined shower_restroom_sqm seamlessly
    if (stalls.shower_sqm != null || stalls.restroom_sqm != null) {
      setShowerSqm(stalls.shower_sqm != null ? String(stalls.shower_sqm) : "");
      setRestroomSqm(stalls.restroom_sqm != null ? String(stalls.restroom_sqm) : "");
    } else if (stalls.shower_restroom_sqm != null) {
      const half = Math.round((Number(stalls.shower_restroom_sqm) / 2) * 10) / 10;
      setShowerSqm(String(half));
      setRestroomSqm(String(Number(stalls.shower_restroom_sqm) - half));
    } else {
      setShowerSqm("");
      setRestroomSqm("");
    }

    setCapexCivil(
      toNum(tss?.binding_capex_civil ?? candidate.est_civil_capex_delta)?.toString() ?? ""
    );
    setCapexGrid(
      toNum(tss?.binding_capex_grid ?? candidate.est_grid_tiein_capex)?.toString() ?? ""
    );
    setCapexSolar(toNum(tss?.binding_capex_solar_power)?.toString() ?? "");
    setApplySolarDelta(false);
  }, [tss, candidate.est_civil_capex_delta, candidate.est_grid_tiein_capex]);

  const totalStallsSqm =
    (Number(cafeSqm) || 0) +
    (Number(repairSqm) || 0) +
    (Number(showerSqm) || 0) +
    (Number(restroomSqm) || 0);
  const usableArea = toNum(candidate.usable_area_sqm);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.upsertTss(candidate.id, {
        survey_date: surveyDate || null,
        kplc_transformer_id: transformerId.trim() || null,
        distance_to_3phase_m: distance3ph !== "" ? Number(distance3ph) : null,
        transformer_headroom_kva: headroomKva !== "" ? Number(headroomKva) : null,
        soil_type: soilType || null,
        drainage_plan: drainagePlan.trim() || null,
        planned_charging_bays: chargingBays !== "" ? Number(chargingBays) : null,
        planned_solar_kwp: solarKwp !== "" ? Number(solarKwp) : null,
        planned_bess_kwh: bessKwh !== "" ? Number(bessKwh) : null,
        ecosystem_stalls_json: {
          cafe_sqm: cafeSqm !== "" ? Number(cafeSqm) : null,
          repair_sqm: repairSqm !== "" ? Number(repairSqm) : null,
          shower_sqm: showerSqm !== "" ? Number(showerSqm) : null,
          restroom_sqm: restroomSqm !== "" ? Number(restroomSqm) : null,
        },
        binding_capex_civil: capexCivil !== "" ? Number(capexCivil) : null,
        binding_capex_grid: capexGrid !== "" ? Number(capexGrid) : null,
        binding_capex_solar_power: capexSolar !== "" ? Number(capexSolar) : null,
        apply_solar_capex_to_delta: applySolarDelta,
        currency_code: candidate.currency_code,
        tss_status: tssStatus,
      });
      await onSaved(saved);
      setNotice(
        `TSS saved (${TSS_STATUS_LABELS[saved.tss_status]}). Binding CapEx synced and 3-Year Cost Delta refreshed.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save TSS");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Header */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-lg border border-edge bg-surface p-3">
          <span className="text-[10px] font-semibold uppercase text-muted">TSS Status</span>
          <div className="mt-1.5">
            <span
              className={`inline-block rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusPillClasses(
                tss?.tss_status ?? "SCHEDULED"
              )}`}
            >
              {tss ? TSS_STATUS_LABELS[tss.tss_status] : "Not Created"}
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-surface p-3">
          <span className="text-[10px] font-semibold uppercase text-muted">
            KPLC Transformer
          </span>
          <p className="mt-1 font-mono text-xs font-bold text-primary">
            {tss?.kplc_transformer_id ?? "—"}
          </p>
        </div>
        <div className="rounded-lg border border-edge bg-surface p-3">
          <span className="text-[10px] font-semibold uppercase text-muted">3-Ph Tie-In</span>
          <p className="mt-1 font-mono text-xs font-bold text-primary">
            {tss?.distance_to_3phase_m != null ? `${tss.distance_to_3phase_m} m` : "—"}
          </p>
        </div>
        <div className="rounded-lg border border-edge bg-surface p-3">
          <span className="text-[10px] font-semibold uppercase text-muted">Headroom</span>
          <p className="mt-1 font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300">
            {toNum(tss?.transformer_headroom_kva) != null
              ? `${toNum(tss?.transformer_headroom_kva)} kVA`
              : "—"}
          </p>
        </div>
        <div className="rounded-lg border border-edge bg-surface p-3">
          <span className="text-[10px] font-semibold uppercase text-muted">
            Bays / Solar / BESS
          </span>
          <p className="mt-1 font-mono text-xs font-bold text-primary">
            {tss?.planned_charging_bays ?? "—"} / {toNum(tss?.planned_solar_kwp) ?? "—"} kWp /{" "}
            {toNum(tss?.planned_bess_kwh) ?? "—"} kWh
          </p>
        </div>
      </div>

      {soilType === "BLACK_COTTON" && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-100"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <strong>Black Cotton Soil Warning:</strong> Expansive clay requires deep excavation and
            murram/hardcore backfill. Verify binding civil CapEx covers foundation and drainage.
          </div>
        </div>
      )}

      {/* Main TSS Form */}
      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-lg border border-edge bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-primary">
              Technical Site Survey (Engineering Sign-Off)
            </h2>
          </div>
          {tss?.approved_at && (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approved {formatShortDate(tss.approved_at)}
            </span>
          )}
        </div>

        {error && <ErrorBanner message={error} />}
        {notice && (
          <div className="rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* Section 1: Survey Meta & KPLC Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="tss-status" className="block text-[11px] text-muted">
              TSS Status
            </label>
            <select
              id="tss-status"
              disabled={!canEdit}
              value={tssStatus}
              onChange={(e) => setTssStatus(e.target.value as TssStatus)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            >
              {TSS_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {TSS_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tss-date" className="block text-[11px] text-muted">
              Survey Date
            </label>
            <input
              id="tss-date"
              type="date"
              disabled={!canEdit}
              value={surveyDate}
              onChange={(e) => setSurveyDate(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="tss-tx" className="block text-[11px] text-muted">
              KPLC Transformer ID
            </label>
            <input
              id="tss-tx"
              type="text"
              disabled={!canEdit}
              placeholder="e.g. KPLC-NBO-KAS-TX204"
              value={transformerId}
              onChange={(e) => setTransformerId(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="tss-dist" className="block text-[11px] text-muted">
              3-Phase Tie-In Distance (m)
            </label>
            <input
              id="tss-dist"
              type="number"
              min={0}
              disabled={!canEdit}
              value={distance3ph}
              onChange={(e) => setDistance3ph(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="tss-kva" className="block text-[11px] text-muted">
              Transformer Headroom (kVA)
            </label>
            <input
              id="tss-kva"
              type="number"
              step="0.1"
              min={0}
              disabled={!canEdit}
              value={headroomKva}
              onChange={(e) => setHeadroomKva(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        {/* Section 2: Soil & Planned Capacity */}
        <div className="grid grid-cols-1 gap-4 border-t border-edge pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="tss-soil" className="block text-[11px] text-muted">
              Soil Type
            </label>
            <select
              id="tss-soil"
              disabled={!canEdit}
              value={soilType}
              onChange={(e) => setSoilType(e.target.value as SoilType | "")}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            >
              <option value="">Select soil...</option>
              {SOIL_TYPES.map((s) => (
                <option key={s} value={s}>
                  {SOIL_TYPE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tss-bays" className="block text-[11px] text-muted">
              Planned Charging Bays
            </label>
            <input
              id="tss-bays"
              type="number"
              min={0}
              disabled={!canEdit}
              value={chargingBays}
              onChange={(e) => setChargingBays(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="tss-solar" className="block text-[11px] text-muted">
              Planned Solar Canopy (kWp)
            </label>
            <input
              id="tss-solar"
              type="number"
              step="0.1"
              min={0}
              disabled={!canEdit}
              value={solarKwp}
              onChange={(e) => setSolarKwp(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="tss-bess" className="block text-[11px] text-muted">
              Planned BESS Buffer (kWh)
            </label>
            <input
              id="tss-bess"
              type="number"
              step="0.1"
              min={0}
              disabled={!canEdit}
              value={bessKwh}
              onChange={(e) => setBessKwh(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label htmlFor="tss-drainage" className="block text-[11px] text-muted">
            Drainage & Civil Plan
          </label>
          <textarea
            id="tss-drainage"
            rows={2}
            disabled={!canEdit}
            value={drainagePlan}
            onChange={(e) => setDrainagePlan(e.target.value)}
            placeholder="Stormwater runoff culvert tie-in, septic tank capacity, excavation notes..."
            className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        {/* Section 3: Ecosystem Stall m² Breakdown */}
        <div className="space-y-3 border-t border-edge pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-secondary">
              Pumzika Zone Ecosystem Stall Allocation (m²)
            </h3>
            <span className="font-mono text-[11px] text-muted">
              Stalls total: <strong className="text-primary">{totalStallsSqm} m²</strong>
              {usableArea != null && (
                <>
                  {" "}
                  / {usableArea} m² usable (
                  <strong
                    className={
                      usableArea - totalStallsSqm < 180 ? "text-amber-900 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300"
                    }
                  >
                    {Math.round(usableArea - totalStallsSqm)} m² left for bays/circulation
                  </strong>
                  )
                </>
              )}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="tss-cafe" className="block text-[11px] text-muted">
                Pumzika Zone Café Kiosk (m²)
              </label>
              <input
                id="tss-cafe"
                type="number"
                step="0.5"
                min={0}
                disabled={!canEdit}
                value={cafeSqm}
                onChange={(e) => setCafeSqm(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="tss-repair" className="block text-[11px] text-muted">
                Repair Bay (m²)
              </label>
              <input
                id="tss-repair"
                type="number"
                step="0.5"
                min={0}
                disabled={!canEdit}
                value={repairSqm}
                onChange={(e) => setRepairSqm(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="tss-shower" className="block text-[11px] text-muted">
                Pumzika Zone Shower Block (m²)
              </label>
              <input
                id="tss-shower"
                type="number"
                step="0.5"
                min={0}
                disabled={!canEdit}
                value={showerSqm}
                onChange={(e) => setShowerSqm(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="tss-restroom" className="block text-[11px] text-muted">
                Restroom Block (m²)
              </label>
              <input
                id="tss-restroom"
                type="number"
                step="0.5"
                min={0}
                disabled={!canEdit}
                value={restroomSqm}
                onChange={(e) => setRestroomSqm(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* Section 4: Binding CapEx (Refreshes 3-Yr Cost Delta) */}
        <div className="space-y-3 border-t border-edge pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Binding CapEx ({candidate.currency_code})
              </h3>
            </div>
            <span className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
              Current 3-Yr Cost Delta:{" "}
              {formatCurrency(candidate.cost_delta_3yr_local, candidate.currency_code)} (
              {formatCurrency(candidate.cost_delta_3yr_usd, "USD")})
            </span>
          </div>
          <p className="text-[11px] text-muted">
            Saving binding Civil &amp; Grid CapEx automatically updates the candidate&apos;s
            3-Year Cost Delta on the server.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="tss-capex-civil" className="block text-[11px] text-muted">
                Binding Civil CapEx ({candidate.currency_code})
              </label>
              <input
                id="tss-capex-civil"
                type="number"
                min={0}
                disabled={!canEdit}
                value={capexCivil}
                onChange={(e) => setCapexCivil(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="tss-capex-grid" className="block text-[11px] text-muted">
                Binding Grid Tie-In CapEx ({candidate.currency_code})
              </label>
              <input
                id="tss-capex-grid"
                type="number"
                min={0}
                disabled={!canEdit}
                value={capexGrid}
                onChange={(e) => setCapexGrid(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="tss-capex-solar" className="block text-[11px] text-muted">
                Binding Solar / Power CapEx ({candidate.currency_code})
              </label>
              <input
                id="tss-capex-solar"
                type="number"
                min={0}
                disabled={!canEdit}
                value={capexSolar}
                onChange={(e) => setCapexSolar(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          {canEdit && (
            <label className="inline-flex items-center gap-2 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={applySolarDelta}
                onChange={(e) => setApplySolarDelta(e.target.checked)}
                className="rounded border-edge-strong bg-surface-input text-emerald-500"
              />
              Also copy Binding Solar/Power CapEx into 3-Year Cost Delta (only if this represents
              extra delta above baseline)
            </label>
          )}
        </div>

        {canEdit && (
          <div className="flex items-center justify-end border-t border-edge pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving TSS & Refreshing Cost..." : "Save TSS & Refresh 3-Yr Cost"}
            </button>
          </div>
        )}
      </form>

      {/* Embedded TSS Drawings Vault */}
      <DocumentVaultTab
        candidateId={candidate.id}
        media={media}
        defaultTag="TSS_DRAWING"
        filterTags={["TSS_DRAWING", "TRANSFORMER_POLE"]}
        readOnly={isGraduated || !capabilities.canEditTss}
        title="TSS Engineering Drawings & Transformer Photos"
        onChanged={onMediaChanged}
      />
    </div>
  );
}
