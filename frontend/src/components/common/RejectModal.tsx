import { useState } from "react";
import { Skull } from "lucide-react";
import { api } from "../../lib/api";
import { STANDARD_GRAVEYARD_REASON_CODES } from "../../lib/domain";
import type { SiteCandidateResponse } from "../../types/api";
import { ErrorBanner } from "./EmptyErrorState";
import { Modal } from "./Modal";

interface RejectModalProps {
  open: boolean;
  candidate: SiteCandidateResponse | null;
  defaultReasonCodes?: string[];
  onClose: () => void;
  onRejected: (updated: SiteCandidateResponse) => void;
}

export function RejectModal({
  open,
  candidate,
  defaultReasonCodes = [],
  onClose,
  onRejected,
}: RejectModalProps) {
  const [selectedCodes, setSelectedCodes] = useState<string[]>(defaultReasonCodes);
  const [customCode, setCustomCode] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleCode = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!candidate) return;
    const allCodes = [...selectedCodes];
    if (customCode.trim()) {
      allCodes.push(customCode.trim().toUpperCase().replace(/\s+/g, "_"));
    }
    if (allCodes.length === 0) {
      setError("Select at least one rejection reason code.");
      return;
    }
    if (notes.trim().length < 3) {
      setError("Provide rejection rationale notes (at least 3 characters).");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.rejectCandidate(candidate.id, {
        graveyard_reason_codes: allCodes,
        graveyard_notes: notes.trim(),
      });
      setSelectedCodes([]);
      setCustomCode("");
      setNotes("");
      onRejected(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reject candidate");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(candidate)}
      title="Move Candidate to Graveyard"
      subtitle={
        candidate
          ? `${candidate.candidate_code} — ${candidate.name}. Lot remains pinned on the Graveyard GIS layer to prevent re-scouting.`
          : undefined
      }
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBanner message={error} />}

        <div>
          <span className="block text-xs font-semibold uppercase tracking-wide text-slate-300">
            Structured Reason Codes *
          </span>
          <p className="mt-0.5 text-xs text-slate-400">
            Select all knockout, technical, or commercial reasons that disqualified this plot.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {STANDARD_GRAVEYARD_REASON_CODES.map((item) => {
              const active = selectedCodes.includes(item.code);
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => toggleCode(item.code)}
                  className={`rounded border px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? "border-rose-400 bg-rose-500/20 text-rose-200"
                      : "border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="custom-reason-code"
            className="block text-xs font-medium text-slate-300"
          >
            Additional Custom Code (Optional)
          </label>
          <input
            id="custom-reason-code"
            type="text"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value)}
            placeholder="e.g. NEIGHBOR_OPPOSITION"
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="graveyard-notes" className="block text-xs font-medium text-slate-300">
            Field / Commercial Evidence Notes *
          </label>
          <textarea
            id="graveyard-notes"
            rows={3}
            required
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Document exact site evidence (e.g., stormwater pooling, KeNHA road setback, landlord asking 180k KES non-negotiable) so future scouts avoid repeating work..."
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            <Skull className="h-3.5 w-3.5" />
            {submitting ? "Moving to Graveyard..." : "Confirm Move to Graveyard"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
