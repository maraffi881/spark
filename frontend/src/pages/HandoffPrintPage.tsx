import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, FlaskConical, Printer } from "lucide-react";
import { useMode } from "../context/ModeContext";
import { api } from "../lib/api";
import {
  CONTRACT_TYPE_LABELS,
  MEDIA_TAG_META,
  PERMIT_CATEGORY_LABELS,
  formatCurrency,
  formatDateTime,
  formatShortDate,
} from "../lib/domain";
import type { InventoryHandoffSnapshotResponse } from "../types/api";
import { ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";

export function HandoffPrintPage() {
  const { candidateId } = useParams<{ candidateId: string }>();
  const { isPlayground } = useMode();
  const [snapshot, setSnapshot] = useState<InventoryHandoffSnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!candidateId) return;
    setLoading(true);
    api
      .getHandoffSnapshot(candidateId)
      .then((snap) => {
        setSnapshot(snap);
        if (!snap) setError("No immutable handoff snapshot exists for this candidate yet.");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load snapshot"))
      .finally(() => setLoading(false));
  }, [candidateId]);

  const handleDownloadJson = async () => {
    if (!candidateId || !snapshot) return;
    const blob = await api.fetchHandoffSnapshotJsonBlob(candidateId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${snapshot.inventory_site_id}-handoff.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <LoadingBlock rows={6} label="Loading printable handoff summary" />
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-4">
        <ErrorBanner message={error ?? "Handoff snapshot not found"} />
        <Link
          to={candidateId ? `/candidates/${candidateId}` : "/candidates"}
          className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Candidate Workspace
        </Link>
      </div>
    );
  }

  const p = snapshot.snapshot_payload;
  const cand = (p.candidate as Record<string, unknown>) ?? {};
  const ring = (p.search_ring as Record<string, unknown>) ?? {};
  const landlord = (p.landlord as Record<string, unknown>) ?? {};
  const tss = (p.tss as Record<string, unknown>) ?? {};
  const lease = (p.lease as Record<string, unknown>) ?? {};
  const ntp = (p.ntp as Record<string, unknown>) ?? {};
  const permits = (Array.isArray(p.permits) ? p.permits : []) as Record<string, unknown>[];
  const docs = (Array.isArray(p.documents) ? p.documents : []) as Record<string, unknown>[];

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Screen-only Action Toolbar */}
      <div className="print:hidden sticky top-0 z-10 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
          <Link
            to={`/candidates/${candidateId}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Workspace
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadJson()}
              className="inline-flex items-center gap-1.5 rounded border border-slate-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save as PDF
            </button>
          </div>
        </div>
      </div>

      {/* Printable White-Paper Handoff Document */}
      {isPlayground && (
        <div className="border-b-2 border-violet-400 bg-violet-100 px-6 py-2 text-center text-xs font-bold uppercase tracking-wider text-violet-900">
          <FlaskConical className="mr-1.5 inline h-3.5 w-3.5 align-text-bottom" />
          PLAYGROUND SANDBOX — SAMPLE DATA ONLY (NOT LIVE OPERATIONAL RECORDS)
        </div>
      )}
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
          <div className="space-y-1.5">
            <img
              src="/branding/voltbay-logo-primary.png"
              alt="VoltBay"
              className="h-8 w-auto object-contain"
            />
            <p className="font-mono text-xs font-bold uppercase tracking-widest text-emerald-700">
              VoltBay Site Planner · Operational Inventory Handoff Pack
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {String(cand.name ?? snapshot.inventory_site_id)}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Search Ring: {String(ring.ring_code ?? "")} — {String(ring.name ?? "")} (
              {String(ring.city_county ?? "")})
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono text-lg font-bold text-slate-900">
              {snapshot.inventory_site_id}
            </div>
            <div className="text-xs text-slate-600">
              NTP Issued: {formatDateTime(snapshot.ntp_issued_at)}
            </div>
            <div className="text-xs text-slate-500">
              Issued By: {String(ntp.issued_by_name ?? "Admin")}
            </div>
          </div>
        </header>

        {/* Site Summary Grid */}
        <section className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
          <div className="rounded border border-slate-300 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-500">Candidate Code</div>
            <div className="mt-1 font-mono font-bold">{String(cand.candidate_code ?? "—")}</div>
          </div>
          <div className="rounded border border-slate-300 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-500">Final Score</div>
            <div className="mt-1 font-mono font-bold">
              {String(cand.final_score ?? "—")} / 100 ({String(cand.decision_tier ?? "")})
            </div>
          </div>
          <div className="rounded border border-slate-300 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-500">Coordinates</div>
            <div className="mt-1 font-mono">
              {typeof cand.lat === "number" ? cand.lat.toFixed(5) : "—"},{" "}
              {typeof cand.lng === "number" ? cand.lng.toFixed(5) : "—"}
            </div>
          </div>
          <div className="rounded border border-slate-300 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-500">3-Yr Cost Delta</div>
            <div className="mt-1 font-mono font-bold">
              {formatCurrency(
                cand.cost_delta_3yr_usd as number | null,
                "USD"
              )}
            </div>
          </div>
        </section>

        {/* TSS Engineering Specs */}
        <section className="space-y-2">
          <h2 className="border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wider text-slate-800">
            1. Approved Technical Site Survey (TSS)
          </h2>
          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-slate-500">KPLC Transformer</dt>
              <dd className="font-mono font-semibold">{String(tss.kplc_transformer_id ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-slate-500">3-Phase Distance</dt>
              <dd className="font-mono font-semibold">{String(tss.distance_to_3phase_m ?? "—")} m</dd>
            </div>
            <div>
              <dt className="text-slate-500">Headroom</dt>
              <dd className="font-mono font-semibold">
                {String(tss.transformer_headroom_kva ?? "—")} kVA
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Soil Type</dt>
              <dd className="font-mono font-semibold">{String(tss.soil_type ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Charging Bays</dt>
              <dd className="font-mono font-semibold">{String(tss.planned_charging_bays ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Solar Canopy</dt>
              <dd className="font-mono font-semibold">{String(tss.planned_solar_kwp ?? "—")} kWp</dd>
            </div>
            <div>
              <dt className="text-slate-500">BESS Buffer</dt>
              <dd className="font-mono font-semibold">{String(tss.planned_bess_kwh ?? "—")} kWh</dd>
            </div>
            <div>
              <dt className="text-slate-500">Binding Civil / Grid</dt>
              <dd className="font-mono font-semibold">
                {formatCurrency(
                  tss.binding_capex_civil as number | null,
                  String(tss.currency_code ?? "KES"),
                  true
                )}{" "}
                /{" "}
                {formatCurrency(
                  tss.binding_capex_grid as number | null,
                  String(tss.currency_code ?? "KES"),
                  true
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Lease & Landlord */}
        <section className="space-y-2">
          <h2 className="border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wider text-slate-800">
            2. Landlord &amp; Executed Lease Summary
          </h2>
          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Landlord Organization</dt>
              <dd className="font-semibold">{String(landlord.name ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Parcel LR #</dt>
              <dd className="font-mono font-semibold">{String(cand.parcel_lr_number ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Ardhisasa Verified</dt>
              <dd className="font-semibold text-emerald-700">
                {lease.ardhisasa_title_verified
                  ? `YES (${formatShortDate(lease.title_search_date as string | null)})`
                  : "NO"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Contract Type</dt>
              <dd className="font-semibold">
                {CONTRACT_TYPE_LABELS[lease.contract_type as keyof typeof CONTRACT_TYPE_LABELS] ??
                  String(lease.contract_type ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Base Rent &amp; Grace</dt>
              <dd className="font-mono font-semibold">
                {formatCurrency(
                  lease.monthly_base_rent as number | null,
                  String(lease.currency_code ?? "KES")
                )}
                /mo ({String(lease.rent_free_grace_months ?? 0)}m free)
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Escalation / Term</dt>
              <dd className="font-mono font-semibold">
                {String(lease.escalation_pct ?? "0")}% /{" "}
                {String(lease.escalation_interval_months ?? "—")}m ·{" "}
                {String(lease.term_months ?? "—")} mo
              </dd>
            </div>
          </dl>
        </section>

        {/* Regulatory & Utility Permits */}
        <section className="space-y-2">
          <h2 className="border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wider text-slate-800">
            3. Regulatory &amp; Utility (DSO) Permits
          </h2>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                <th className="p-2">Category</th>
                <th className="p-2">Authority</th>
                <th className="p-2">Reference #</th>
                <th className="p-2">Status</th>
                <th className="p-2">Approved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {permits.map((pm, idx) => (
                <tr key={String(pm.id ?? idx)}>
                  <td className="p-2 font-medium">
                    {PERMIT_CATEGORY_LABELS[pm.category as keyof typeof PERMIT_CATEGORY_LABELS] ??
                      String(pm.category)}
                  </td>
                  <td className="p-2">{String(pm.authority_name ?? "—")}</td>
                  <td className="p-2 font-mono">{String(pm.reference_number ?? "—")}</td>
                  <td className="p-2 font-mono font-semibold text-emerald-700">
                    {String(pm.status ?? "")}
                  </td>
                  <td className="p-2 font-mono">
                    {formatShortDate(pm.approved_at as string | null)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Document Vault Manifest */}
        <section className="space-y-2">
          <h2 className="border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wider text-slate-800">
            4. Document Vault Manifest ({docs.length})
          </h2>
          {docs.length === 0 ? (
            <p className="text-xs text-slate-500">No vaulted files attached at snapshot time.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs">
              {docs.map((d, idx) => (
                <li key={String(d.id ?? idx)} className="flex justify-between py-1.5">
                  <span className="font-mono">{String(d.filename ?? "file")}</span>
                  <span className="text-slate-600">
                    {MEDIA_TAG_META[d.media_tag as keyof typeof MEDIA_TAG_META]?.label ??
                      String(d.media_tag)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="border-t border-slate-300 pt-3 font-mono text-[10px] text-slate-500">
          Immutable Snapshot ID: {snapshot.id} · Integrity SHA-256:{" "}
          {String(p.integrity_sha256 ?? "—")}
        </footer>
      </main>
    </div>
  );
}
