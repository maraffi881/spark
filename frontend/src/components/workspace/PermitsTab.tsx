import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  PERMIT_CATEGORY_LABELS,
  PERMIT_STATUS_LABELS,
  formatCurrency,
  formatShortDate,
  toNum,
} from "../../lib/domain";
import type {
  PermitCategory,
  PermitStatus,
  PermitUtilityTaskPayload,
  PermitUtilityTaskResponse,
  SiteCandidateResponse,
  SiteMediaResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";
import { Modal } from "../common/Modal";

interface PermitsTabProps {
  candidate: SiteCandidateResponse;
  permits: PermitUtilityTaskResponse[];
  media: SiteMediaResponse[];
  onChanged: () => Promise<void> | void;
}

const PERMIT_CATEGORIES: PermitCategory[] = [
  "DSO_GRID_INTERCONNECTION",
  "ENERGY_REGULATOR_EPRA",
  "ENVIRONMENTAL_NEMA",
  "COUNTY_ZONING_CHANGE_OF_USER",
  "COUNTY_BUILDING_CANOPY",
  "COUNTY_SBP",
  "PUBLIC_HEALTH_CAFE_SHOWER",
  "FIRE_SAFETY_BATTERY",
  "WAYLEAVE_TRENCHING",
];

const PERMIT_STATUSES: PermitStatus[] = [
  "NOT_STARTED",
  "DOCS_PREPARING",
  "SUBMITTED",
  "INSPECTION_SCHEDULED",
  "QUOTED_AWAITING_PAYMENT",
  "APPROVED",
  "REJECTED",
  "BLOCKED",
];

function statusBadgeClass(status: PermitStatus): string {
  switch (status) {
    case "APPROVED":
      return "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
    case "REJECTED":
    case "BLOCKED":
      return "border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300";
    case "QUOTED_AWAITING_PAYMENT":
    case "INSPECTION_SCHEDULED":
      return "border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300";
    case "SUBMITTED":
    case "DOCS_PREPARING":
      return "border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300";
    default:
      return "border-edge-strong bg-surface-subtle text-secondary";
  }
}

export function PermitsTab({ candidate, permits, media, onChanged }: PermitsTabProps) {
  const { capabilities } = useAuth();
  const isGraduated = candidate.stage === "GRADUATED_TO_INVENTORY";
  const canEdit = capabilities.canEditPermits && !isGraduated;

  const [provisioning, setProvisioning] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PermitUtilityTaskResponse | null>(null);
  const [form, setForm] = useState<PermitUtilityTaskPayload>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const certMedia = media.filter((m) => m.media_tag === "PERMIT_PDF" || m.media_tag === "OTHER");

  const mandatory = permits.filter((p) => p.is_mandatory_for_ntp);
  const approvedMandatory = mandatory.filter((p) => p.status === "APPROVED");
  const totalQuotedFees = permits.reduce(
    (sum, p) => sum + (toNum(p.quoted_fee_amount) ?? 0),
    0
  );

  const handleProvision = async () => {
    setProvisioning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.provisionKenyaPermits(candidate.id);
      setNotice(
        res.created_count > 0
          ? `Provisioned ${res.created_count} Kenya starter permit track(s) (${res.skipped_count} already existed).`
          : "All 8 Kenya starter permit tracks are already provisioned."
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to provision Kenya checklist");
    } finally {
      setProvisioning(false);
    }
  };

  const handleQuickStatusChange = async (permit: PermitUtilityTaskResponse, status: PermitStatus) => {
    setUpdatingId(permit.id);
    setError(null);
    setNotice(null);
    try {
      await api.updatePermit(candidate.id, permit.id, { status });
      setNotice(`Updated ${PERMIT_CATEGORY_LABELS[permit.category]} → ${PERMIT_STATUS_LABELS[status]}.`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update permit status");
    } finally {
      setUpdatingId(null);
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      category: "DSO_GRID_INTERCONNECTION",
      authority_name: "KPLC",
      reference_number: "",
      status: "NOT_STARTED",
      is_mandatory_for_ntp: true,
      quoted_fee_amount: undefined,
      currency_code: candidate.currency_code,
      submitted_at: "",
      due_or_expiry_date: "",
      approved_at: "",
      blocker_notes: "",
      certificate_media_id: undefined,
    });
    setModalOpen(true);
  };

  const openEditModal = (p: PermitUtilityTaskResponse) => {
    setEditing(p);
    setForm({
      category: p.category,
      authority_name: p.authority_name,
      reference_number: p.reference_number ?? "",
      status: p.status,
      is_mandatory_for_ntp: p.is_mandatory_for_ntp,
      quoted_fee_amount: toNum(p.quoted_fee_amount) ?? undefined,
      currency_code: p.currency_code,
      submitted_at: p.submitted_at ?? "",
      due_or_expiry_date: p.due_or_expiry_date ?? "",
      approved_at: p.approved_at ?? "",
      blocker_notes: p.blocker_notes ?? "",
      certificate_media_id: p.certificate_media_id ?? undefined,
    });
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const payload: PermitUtilityTaskPayload = {
      ...form,
      reference_number: form.reference_number?.trim() || null,
      submitted_at: form.submitted_at || null,
      due_or_expiry_date: form.due_or_expiry_date || null,
      approved_at: form.approved_at || null,
      blocker_notes: form.blocker_notes?.trim() || null,
      certificate_media_id: form.certificate_media_id || null,
      quoted_fee_amount:
        form.quoted_fee_amount !== undefined && !Number.isNaN(form.quoted_fee_amount)
          ? form.quoted_fee_amount
          : null,
    };
    try {
      if (editing) {
        await api.updatePermit(candidate.id, editing.id, payload);
        setNotice("Permit task updated.");
      } else {
        await api.createPermit(candidate.id, payload);
        setNotice("Permit task added.");
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save permit task");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (permitId: string) => {
    setUpdatingId(permitId);
    setError(null);
    setNotice(null);
    try {
      await api.deletePermit(candidate.id, permitId);
      setNotice("Permit task removed.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete permit task");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDownloadCert = async (mediaId: string) => {
    const item = media.find((m) => m.id === mediaId);
    try {
      const blob = await api.fetchMediaBlob(mediaId, false);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Failed to open certificate ${item?.filename ?? mediaId}`
      );
    }
  };

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Header & Summary Strip */}
      <section className="space-y-4 rounded-lg border border-edge bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-primary">
                Regulatory &amp; Utility (DSO) Permits Checklist
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              All mandatory permits must be <strong>APPROVED</strong> before Stage 4B Ready-to-Build
              (NTP) graduation.
            </p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={provisioning}
                onClick={() => void handleProvision()}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {provisioning ? "Provisioning..." : "Provision Kenya Starter Checklist"}
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Permit
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded border border-edge bg-surface-input p-3">
            <span className="text-[10px] uppercase text-muted">Mandatory NTP Progress</span>
            <p className="mt-1 flex items-center gap-2 font-mono text-base font-bold text-primary">
              {approvedMandatory.length} / {mandatory.length}
              {mandatory.length > 0 && approvedMandatory.length === mandatory.length ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              )}
            </p>
          </div>
          <div className="rounded border border-edge bg-surface-input p-3">
            <span className="text-[10px] uppercase text-muted">Total Quoted Fees</span>
            <p className="mt-1 font-mono text-base font-bold text-primary">
              {formatCurrency(totalQuotedFees, candidate.currency_code)}
            </p>
          </div>
          <div className="rounded border border-edge bg-surface-input p-3">
            <span className="text-[10px] uppercase text-muted">Open Blockers</span>
            <p className="mt-1 font-mono text-base font-bold text-amber-900 dark:text-amber-300">
              {permits.filter((p) => p.status !== "APPROVED" && p.blocker_notes).length}
            </p>
          </div>
        </div>

        {/* Permits Table */}
        {permits.length === 0 ? (
          <div className="rounded-md border border-dashed border-edge-strong bg-surface-subtle px-4 py-8 text-center text-xs text-muted">
            No permit tasks tracked yet. Click{" "}
            <strong className="text-emerald-800 dark:text-emerald-300">Provision Kenya Starter Checklist</strong> to
            create KPLC, EPRA, NEMA, County Zoning/Building/SBP, Public Health, and Fire Safety
            tracks automatically.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-edge">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-edge bg-surface-input text-[10px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-3 py-2.5">Permit / Authority</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Ref #</th>
                  <th className="px-3 py-2.5">Quoted Fee</th>
                  <th className="px-3 py-2.5">Due / Expiry</th>
                  <th className="px-3 py-2.5">Cert / Blocker</th>
                  {canEdit && <th className="px-3 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-edge-subtle bg-surface">
                {permits.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-hover">
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-semibold text-primary">
                        {PERMIT_CATEGORY_LABELS[p.category] ?? p.category}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <span>{p.authority_name}</span>
                        {p.is_mandatory_for_ntp && (
                          <span className="rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-amber-900 dark:text-amber-300">
                            NTP Gate
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      {canEdit ? (
                        <select
                          aria-label={`Status for ${PERMIT_CATEGORY_LABELS[p.category]}`}
                          disabled={updatingId === p.id}
                          value={p.status}
                          onChange={(e) =>
                            void handleQuickStatusChange(p, e.target.value as PermitStatus)
                          }
                          className={`rounded border px-2 py-1 font-mono text-[10px] font-semibold focus:outline-none ${statusBadgeClass(
                            p.status
                          )}`}
                        >
                          {PERMIT_STATUSES.map((st) => (
                            <option key={st} value={st} className="bg-surface-input text-primary">
                              {PERMIT_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${statusBadgeClass(
                            p.status
                          )}`}
                        >
                          {PERMIT_STATUS_LABELS[p.status]}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-primary">
                      {p.reference_number ?? "—"}
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-primary">
                      {formatCurrency(p.quoted_fee_amount, p.currency_code)}
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-secondary">
                      {p.approved_at ? (
                        <span className="text-emerald-800 dark:text-emerald-300">
                          Approved {formatShortDate(p.approved_at)}
                        </span>
                      ) : (
                        formatShortDate(p.due_or_expiry_date)
                      )}
                    </td>
                    <td className="max-w-[220px] px-3 py-2.5 align-top text-[11px]">
                      {p.certificate_media_id && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadCert(p.certificate_media_id!)}
                          className="mb-1 inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20"
                        >
                          <FileCheck2 className="h-3 w-3" />
                          View Cert
                        </button>
                      )}
                      {p.blocker_notes ? (
                        <p className="text-amber-900 dark:text-amber-200/90">{p.blocker_notes}</p>
                      ) : (
                        !p.certificate_media_id && <span className="text-faint">—</span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2.5 text-right align-top">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="rounded border border-edge-strong bg-surface px-2 py-1 text-[11px] text-primary hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={updatingId === p.id}
                            onClick={() => void handleDelete(p.id)}
                            aria-label={`Delete ${PERMIT_CATEGORY_LABELS[p.category]}`}
                            className="rounded border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/35 p-1 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit / Create Permit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? "Update Permit Task" : "Add Regulatory / Utility Permit"}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveModal} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-cat" className="block text-[11px] text-muted">
                Category
              </label>
              <select
                id="p-cat"
                value={form.category ?? "DSO_GRID_INTERCONNECTION"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, category: e.target.value as PermitCategory }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                {PERMIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {PERMIT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="p-auth" className="block text-[11px] text-muted">
                Authority Name
              </label>
              <input
                id="p-auth"
                type="text"
                required
                value={form.authority_name ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, authority_name: e.target.value }))}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              />
            </div>
            <div>
              <label htmlFor="p-status" className="block text-[11px] text-muted">
                Status
              </label>
              <select
                id="p-status"
                value={form.status ?? "NOT_STARTED"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: e.target.value as PermitStatus }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                {PERMIT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PERMIT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="p-ref" className="block text-[11px] text-muted">
                Reference / Quote #
              </label>
              <input
                id="p-ref"
                type="text"
                value={form.reference_number ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, reference_number: e.target.value }))}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="p-fee" className="block text-[11px] text-muted">
                Quoted Fee ({form.currency_code ?? "KES"})
              </label>
              <input
                id="p-fee"
                type="number"
                min={0}
                value={form.quoted_fee_amount ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    quoted_fee_amount: e.target.value === "" ? undefined : Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-primary"
              />
            </div>
            <div>
              <label htmlFor="p-due" className="block text-[11px] text-muted">
                Due / Expiry Date
              </label>
              <input
                id="p-due"
                type="date"
                value={form.due_or_expiry_date ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, due_or_expiry_date: e.target.value }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              />
            </div>
            <div>
              <label htmlFor="p-sub" className="block text-[11px] text-muted">
                Submitted Date
              </label>
              <input
                id="p-sub"
                type="date"
                value={form.submitted_at ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, submitted_at: e.target.value }))}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              />
            </div>
            <div>
              <label htmlFor="p-cert" className="block text-[11px] text-muted">
                Certificate (Vault PDF)
              </label>
              <select
                id="p-cert"
                value={form.certificate_media_id ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, certificate_media_id: e.target.value || null }))
                }
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
              >
                <option value="">None attached</option>
                {certMedia.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.filename}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-primary">
            <input
              type="checkbox"
              checked={form.is_mandatory_for_ntp ?? true}
              onChange={(e) =>
                setForm((p) => ({ ...p, is_mandatory_for_ntp: e.target.checked }))
              }
              className="rounded border-edge-strong text-emerald-500"
            />
            Mandatory for Stage 4B NTP Graduation
          </label>

          <div>
            <label htmlFor="p-blocker" className="block text-[11px] text-muted">
              Blocker / Compliance Notes
            </label>
            <textarea
              id="p-blocker"
              rows={2}
              value={form.blocker_notes ?? ""}
              onChange={(e) => setForm((p) => ({ ...p, blocker_notes: e.target.value }))}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-primary"
            />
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
              {saving ? "Saving..." : editing ? "Save Permit" : "Add Permit"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
