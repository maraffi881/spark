import { useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSignature,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  CLAUSE_WARNING_LABELS,
  CONTRACT_STATUS_LABELS,
  CONTRACT_TYPE_LABELS,
  formatCurrency,
  formatShortDate,
  maskLandlordPii,
  toNum,
} from "../../lib/domain";
import type {
  ContractLeasePayload,
  ContractLeaseResponse,
  ContractStatus,
  ContractType,
  KycStatus,
  OrganizationResponse,
  SiteCandidateResponse,
  SiteMediaResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";
import { Modal } from "../common/Modal";

interface ContractsTabProps {
  candidate: SiteCandidateResponse;
  contracts: ContractLeaseResponse[];
  landlord: OrganizationResponse | null;
  organizations: OrganizationResponse[];
  media: SiteMediaResponse[];
  onChanged: () => Promise<void> | void;
}

const CONTRACT_TYPES: ContractType[] = [
  "LOI",
  "CONDITIONAL_LEASE",
  "FULL_LEASE",
  "HOST_SITE_REV_SHARE",
];
const CONTRACT_STATUSES: ContractStatus[] = [
  "DRAFT",
  "IN_NEGOTIATION",
  "SIGNED_CONDITIONAL",
  "ACTIVE",
  "EXPIRED",
  "TERMINATED",
];
const KYC_STATUSES: KycStatus[] = ["UNVERIFIED", "PENDING", "VERIFIED", "FLAGGED"];

function kycPillClass(kyc: KycStatus): string {
  switch (kyc) {
    case "VERIFIED":
      return "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
    case "FLAGGED":
      return "border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300";
    case "PENDING":
      return "border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300";
    default:
      return "border-edge-strong bg-surface-subtle text-secondary";
  }
}

export function ContractsTab({
  candidate,
  contracts,
  landlord,
  organizations,
  media,
  onChanged,
}: ContractsTabProps) {
  const { capabilities } = useAuth();
  const isGraduated = candidate.stage === "GRADUATED_TO_INVENTORY";
  const canEdit = capabilities.canEditContracts && !isGraduated;

  // Landlord KYC inline editor state
  const [kycStatus, setKycStatus] = useState<KycStatus>(landlord?.kyc_status ?? "UNVERIFIED");
  const [taxRegId, setTaxRegId] = useState(landlord?.tax_or_reg_id ?? "");
  const [kycNotes, setKycNotes] = useState(landlord?.notes ?? "");
  const [kycSaving, setKycSaving] = useState(false);

  // Contract modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ContractLeaseResponse | null>(null);
  const [form, setForm] = useState<ContractLeasePayload>({});
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const docMedia = media.filter(
    (m) => m.media_tag === "LEASE_PDF" || m.media_tag === "TITLE_DOC" || m.media_tag === "OTHER"
  );

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      landlord_org_id: candidate.landlord_org_id ?? undefined,
      contract_type: contracts.some((c) => c.contract_type === "LOI")
        ? "CONDITIONAL_LEASE"
        : "LOI",
      status: "DRAFT",
      ardhisasa_title_verified: false,
      title_search_date: "",
      monthly_base_rent: toNum(candidate.asking_rent_monthly) ?? undefined,
      revenue_share_pct: undefined,
      security_deposit: undefined,
      currency_code: candidate.currency_code,
      term_months: 84,
      rent_free_grace_months: 2,
      escalation_pct: 7.5,
      escalation_interval_months: 24,
      has_permit_escape_clause: false,
      permits_subletting_ecosystem: false,
      has_equipment_removal_right: false,
      signed_date: "",
      commencement_date: "",
      expiry_date: "",
      document_media_id: undefined,
    });
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (c: ContractLeaseResponse) => {
    setEditing(c);
    setForm({
      landlord_org_id: c.landlord_org_id ?? undefined,
      contract_type: c.contract_type,
      status: c.status,
      ardhisasa_title_verified: c.ardhisasa_title_verified,
      title_search_date: c.title_search_date ?? "",
      monthly_base_rent: toNum(c.monthly_base_rent) ?? undefined,
      revenue_share_pct: toNum(c.revenue_share_pct) ?? undefined,
      security_deposit: toNum(c.security_deposit) ?? undefined,
      currency_code: c.currency_code,
      term_months: c.term_months ?? undefined,
      rent_free_grace_months: c.rent_free_grace_months ?? 0,
      escalation_pct: toNum(c.escalation_pct) ?? undefined,
      escalation_interval_months: c.escalation_interval_months ?? undefined,
      has_permit_escape_clause: c.has_permit_escape_clause,
      permits_subletting_ecosystem: c.permits_subletting_ecosystem,
      has_equipment_removal_right: c.has_equipment_removal_right,
      signed_date: c.signed_date ?? "",
      commencement_date: c.commencement_date ?? "",
      expiry_date: c.expiry_date ?? "",
      document_media_id: c.document_media_id ?? undefined,
    });
    setError(null);
    setModalOpen(true);
  };

  const handleSaveKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!landlord) return;
    setKycSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateOrganization(landlord.id, {
        kyc_status: kycStatus,
        tax_or_reg_id: taxRegId.trim() || null,
        notes: kycNotes.trim() || null,
      });
      setNotice(`Updated Landlord KYC status for ${landlord.name} → ${kycStatus}.`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update landlord KYC");
    } finally {
      setKycSaving(false);
    }
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const payload: ContractLeasePayload = {
      ...form,
      landlord_org_id: form.landlord_org_id || null,
      title_search_date: form.title_search_date || null,
      signed_date: form.signed_date || null,
      commencement_date: form.commencement_date || null,
      expiry_date: form.expiry_date || null,
      document_media_id: form.document_media_id || null,
      monthly_base_rent:
        form.monthly_base_rent !== undefined && !Number.isNaN(form.monthly_base_rent)
          ? form.monthly_base_rent
          : null,
      revenue_share_pct:
        form.revenue_share_pct !== undefined && !Number.isNaN(form.revenue_share_pct)
          ? form.revenue_share_pct
          : null,
      security_deposit:
        form.security_deposit !== undefined && !Number.isNaN(form.security_deposit)
          ? form.security_deposit
          : null,
      term_months:
        form.term_months !== undefined && !Number.isNaN(form.term_months)
          ? form.term_months
          : null,
      escalation_pct:
        form.escalation_pct !== undefined && !Number.isNaN(form.escalation_pct)
          ? form.escalation_pct
          : null,
      escalation_interval_months:
        form.escalation_interval_months !== undefined &&
        !Number.isNaN(form.escalation_interval_months)
          ? form.escalation_interval_months
          : null,
    };

    try {
      if (editing) {
        await api.updateContract(candidate.id, editing.id, payload);
        setNotice("Contract updated and 3-Year Cost Delta refreshed.");
      } else {
        await api.createContract(candidate.id, payload);
        setNotice("Contract created and 3-Year Cost Delta refreshed.");
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save contract");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContract = async (contractId: string) => {
    setDeletingId(contractId);
    setError(null);
    setNotice(null);
    try {
      await api.deleteContract(candidate.id, contractId);
      setNotice("Contract removed and 3-Year Cost Delta recalculated.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete contract");
    } finally {
      setDeletingId(null);
    }
  };

  const hasLoi = contracts.some((c) => c.contract_type === "LOI");
  const hasConditional = contracts.some(
    (c) =>
      c.contract_type === "CONDITIONAL_LEASE" ||
      c.contract_type === "HOST_SITE_REV_SHARE"
  );
  const hasActive = contracts.some(
    (c) => c.status === "ACTIVE" || c.contract_type === "FULL_LEASE"
  );

  return (
    <div className="space-y-5">
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Landlord Organization & KYC Card */}
      <section className="rounded-lg border border-edge bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-primary">
              Landlord Organization &amp; KYC Verification
            </h2>
          </div>
          {landlord && (
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${kycPillClass(
                landlord.kyc_status
              )}`}
            >
              KYC: {landlord.kyc_status}
            </span>
          )}
        </div>

        {!landlord ? (
          <p className="mt-3 text-xs text-muted">
            No landlord organization linked to this candidate yet. You can attach one when creating
            a contract below.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <dt className="text-[10px] uppercase text-muted">Landlord Entity</dt>
                <dd className="mt-1 font-medium text-primary">
                  {maskLandlordPii(landlord.name, capabilities.isViewer)}
                </dd>
              </div>
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <dt className="text-[10px] uppercase text-muted">Type</dt>
                <dd className="mt-1 font-mono text-primary">{landlord.org_type}</dd>
              </div>
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <dt className="text-[10px] uppercase text-muted">KRA PIN / CR12</dt>
                <dd className="mt-1 font-mono text-primary">
                  {maskLandlordPii(landlord.tax_or_reg_id, capabilities.isViewer, "Masked")}
                </dd>
              </div>
              <div className="rounded border border-edge bg-surface-input p-2.5">
                <dt className="text-[10px] uppercase text-muted">Parcel LR Number</dt>
                <dd className="mt-1 font-mono text-primary">
                  {maskLandlordPii(candidate.parcel_lr_number, capabilities.isViewer, "Masked")}
                </dd>
              </div>
            </dl>

            {canEdit && (
              <form
                onSubmit={handleSaveKyc}
                className="grid grid-cols-1 gap-3 border-t border-edge pt-3 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-3">
                  <label htmlFor="kyc-status-select" className="block text-[11px] text-muted">
                    KYC Status
                  </label>
                  <select
                    id="kyc-status-select"
                    value={kycStatus}
                    onChange={(e) => setKycStatus(e.target.value as KycStatus)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  >
                    {KYC_STATUSES.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="kyc-tax-id" className="block text-[11px] text-muted">
                    KRA PIN / CR12 Ref
                  </label>
                  <input
                    id="kyc-tax-id"
                    type="text"
                    value={taxRegId}
                    onChange={(e) => setTaxRegId(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="kyc-notes" className="block text-[11px] text-muted">
                    KYC Notes
                  </label>
                  <input
                    id="kyc-notes"
                    type="text"
                    value={kycNotes}
                    onChange={(e) => setKycNotes(e.target.value)}
                    className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={kycSaving}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-hover disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {kycSaving ? "Saving..." : "Update KYC"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Lifecycle Strip & Contracts Header */}
      <section className="space-y-4 rounded-lg border border-edge bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSignature className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-primary">
                LOI &rarr; Conditional Lease &rarr; Active Lease
              </h2>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              {[
                { label: "1. LOI", done: hasLoi },
                { label: "2. Conditional Lease", done: hasConditional },
                { label: "3. Active Lease", done: hasActive },
              ].map((step) => (
                <span
                  key={step.label}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${
                    step.done
                      ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                      : "border-edge-strong bg-surface-input text-faint"
                  }`}
                >
                  {step.done && <CheckCircle2 className="h-3 w-3" />}
                  {step.label}
                </span>
              ))}
            </div>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Contract / Lease
            </button>
          )}
        </div>

        {contracts.length === 0 ? (
          <div className="rounded-md border border-edge bg-surface-subtle px-4 py-8 text-center text-xs text-faint">
            No LOI or lease records created yet.
          </div>
        ) : (
          <div className="space-y-3">
            {contracts.map((c) => (
              <article
                key={c.id}
                className="space-y-3 rounded-lg border border-edge bg-surface-input p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-primary">
                        {CONTRACT_TYPE_LABELS[c.contract_type]}
                      </span>
                      <span className="rounded border border-sky-300 dark:border-sky-500/35 bg-sky-50 dark:bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800 dark:text-sky-300">
                        {CONTRACT_STATUS_LABELS[c.status]}
                      </span>
                      {c.ardhisasa_title_verified ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                          <ShieldCheck className="h-3 w-3" />
                          Ardhisasa Verified
                          {c.title_search_date ? ` (${formatShortDate(c.title_search_date)})` : ""}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                          <ShieldAlert className="h-3 w-3" />
                          Ardhisasa Unverified
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Counterparty:{" "}
                      <strong className="text-primary">
                        {maskLandlordPii(c.landlord_org_name, capabilities.isViewer)}
                      </strong>
                      {c.signed_date && <> · Signed {formatShortDate(c.signed_date)}</>}
                      {c.commencement_date && (
                        <> · Starts {formatShortDate(c.commencement_date)}</>
                      )}
                    </p>
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="rounded border border-edge-strong bg-surface px-2.5 py-1 text-xs font-medium text-primary hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300"
                      >
                        Edit Terms
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === c.id}
                        onClick={() => void handleDeleteContract(c.id)}
                        aria-label={`Delete ${CONTRACT_TYPE_LABELS[c.contract_type]}`}
                        className="rounded border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/35 p-1.5 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Prominent Risk-Gate Clause Warning Badges */}
                {c.clause_warnings.length > 0 && (
                  <div
                    role="alert"
                    className="flex flex-wrap gap-2 rounded-md border border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/40 p-2.5"
                  >
                    {c.clause_warnings.map((w) => (
                      <span
                        key={w}
                        className="inline-flex items-center gap-1.5 rounded border border-rose-300 dark:border-rose-400/60 bg-rose-50 dark:bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-800 dark:text-rose-200"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-800 dark:text-rose-300" />
                        {CLAUSE_WARNING_LABELS[w] ?? w}
                      </span>
                    ))}
                  </div>
                )}

                {/* Commercial Terms Grid */}
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                  <div>
                    <dt className="text-[10px] uppercase text-faint">Monthly Base Rent</dt>
                    <dd className="mt-0.5 font-mono font-bold text-primary">
                      {formatCurrency(c.monthly_base_rent, c.currency_code)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-faint">Grace Period</dt>
                    <dd className="mt-0.5 font-mono text-emerald-800 dark:text-emerald-300">
                      {c.rent_free_grace_months ?? 0} month(s) free
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-faint">Escalation</dt>
                    <dd className="mt-0.5 font-mono text-primary">
                      {toNum(c.escalation_pct) != null
                        ? `${toNum(c.escalation_pct)}% / ${c.escalation_interval_months ?? 12}m`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-faint">Term / Deposit</dt>
                    <dd className="mt-0.5 font-mono text-primary">
                      {c.term_months ? `${c.term_months} mo` : "—"} ·{" "}
                      {formatCurrency(c.security_deposit, c.currency_code, true)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-faint">Risk Clauses</dt>
                    <dd className="mt-0.5 text-[11px] text-secondary">
                      {c.clause_warnings.length === 0 ? (
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">All 3 Protected</span>
                      ) : (
                        <span className="font-semibold text-rose-800 dark:text-rose-300">
                          {3 - c.clause_warnings.length}/3 Protected
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Create / Edit Contract Modal */}
      <Modal
        open={modalOpen}
        title={editing ? "Edit Contract / Lease Terms" : "Add Contract / LOI / Lease"}
        subtitle="Changes automatically refresh the candidate's 3-Year Cost Delta."
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveContract} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="c-type" className="block text-[11px] text-muted">
                Contract Type
              </label>
              <select
                id="c-type"
                value={form.contract_type ?? "LOI"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, contract_type: e.target.value as ContractType }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                {CONTRACT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CONTRACT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="c-status" className="block text-[11px] text-muted">
                Lifecycle Status
              </label>
              <select
                id="c-status"
                value={form.status ?? "DRAFT"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: e.target.value as ContractStatus }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                {CONTRACT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {CONTRACT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="c-org" className="block text-[11px] text-muted">
                Landlord Organization
              </label>
              <select
                id="c-org"
                value={form.landlord_org_id ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, landlord_org_id: e.target.value || null }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                <option value="">None / Unassigned</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.kyc_status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Ardhisasa Title Verification */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-edge bg-surface-input p-3">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-primary">
              <input
                type="checkbox"
                checked={Boolean(form.ardhisasa_title_verified)}
                onChange={(e) =>
                  setForm((p) => ({ ...p, ardhisasa_title_verified: e.target.checked }))
                }
                className="h-4 w-4 rounded border-edge-strong text-emerald-500"
              />
              Ardhisasa Official Title Search Verified
            </label>
            <div className="flex items-center gap-2">
              <label htmlFor="c-title-date" className="text-[11px] text-muted">
                Search Date:
              </label>
              <input
                id="c-title-date"
                type="date"
                value={form.title_search_date ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, title_search_date: e.target.value }))
                }
                className="rounded border border-edge-strong bg-surface px-2 py-1 text-primary"
              />
            </div>
          </div>

          {/* Commercial Terms */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="c-rent" className="block text-[11px] text-muted">
                Monthly Base Rent ({form.currency_code ?? "KES"})
              </label>
              <input
                id="c-rent"
                type="number"
                min={0}
                value={form.monthly_base_rent ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    monthly_base_rent: e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-grace" className="block text-[11px] text-muted">
                Rent-Free Grace (months)
              </label>
              <input
                id="c-grace"
                type="number"
                min={0}
                max={36}
                value={form.rent_free_grace_months ?? 0}
                onChange={(e) =>
                  setForm((p) => ({ ...p, rent_free_grace_months: Number(e.target.value) || 0 }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-deposit" className="block text-[11px] text-muted">
                Security Deposit
              </label>
              <input
                id="c-deposit"
                type="number"
                min={0}
                value={form.security_deposit ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    security_deposit: e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-term" className="block text-[11px] text-muted">
                Lease Term (months)
              </label>
              <input
                id="c-term"
                type="number"
                min={1}
                value={form.term_months ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    term_months: e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-esc-pct" className="block text-[11px] text-muted">
                Escalation (%)
              </label>
              <input
                id="c-esc-pct"
                type="number"
                step="0.1"
                min={0}
                value={form.escalation_pct ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    escalation_pct: e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-esc-int" className="block text-[11px] text-muted">
                Escalation Interval (months)
              </label>
              <input
                id="c-esc-int"
                type="number"
                min={1}
                value={form.escalation_interval_months ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    escalation_interval_months:
                      e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
          </div>

          {/* 3 Critical Risk-Gate Clause Flags */}
          <div className="space-y-2 rounded-md border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/20 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-300">
              Mandatory Risk-Gate Clauses
            </p>
            {(
              [
                {
                  key: "has_permit_escape_clause" as const,
                  label: "Permit / KPLC Conditional Escape Clause",
                },
                {
                  key: "permits_subletting_ecosystem" as const,
                  label: "Pumzika Zone Sub-Letting Allowed (Café / Repair / Shower)",
                },
                {
                  key: "has_equipment_removal_right" as const,
                  label: "Modular Equipment / Solar Canopy Removal Right",
                },
              ] as const
            ).map((clause) => {
              const checked = Boolean(form[clause.key]);
              return (
                <label
                  key={clause.key}
                  className="flex cursor-pointer items-center justify-between gap-2 text-xs text-primary"
                >
                  <span className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, [clause.key]: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-edge-strong text-emerald-500"
                    />
                    {clause.label}
                  </span>
                  {!checked && (
                    <span className="rounded bg-rose-50 dark:bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 dark:text-rose-300">
                      WARNING
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          {/* Dates & Vault Document Link */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="c-signed" className="block text-[11px] text-muted">
                Signed Date
              </label>
              <input
                id="c-signed"
                type="date"
                value={form.signed_date ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, signed_date: e.target.value }))}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-start" className="block text-[11px] text-muted">
                Commencement Date
              </label>
              <input
                id="c-start"
                type="date"
                value={form.commencement_date ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, commencement_date: e.target.value }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              />
            </div>
            <div>
              <label htmlFor="c-doc" className="block text-[11px] text-muted">
                Linked Vault Document
              </label>
              <select
                id="c-doc"
                value={form.document_media_id ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, document_media_id: e.target.value || null }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                <option value="">None attached</option>
                {docMedia.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.filename}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-edge pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded border border-edge-strong px-3 py-1.5 text-secondary hover:bg-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {saving ? "Saving..." : editing ? "Save Changes" : "Create Contract"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
