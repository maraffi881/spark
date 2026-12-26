import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { api } from "../../lib/api";
import type { SearchRingResponse, SiteCandidateResponse } from "../../types/api";
import { ErrorBanner } from "./EmptyErrorState";
import { Modal } from "./Modal";

interface ReopenModalProps {
  open: boolean;
  candidate: SiteCandidateResponse | null;
  rings: SearchRingResponse[];
  onClose: () => void;
  onReopened: (updated: SiteCandidateResponse) => void;
}

export function ReopenModal({
  open,
  candidate,
  rings,
  onClose,
  onReopened,
}: ReopenModalProps) {
  const [notes, setNotes] = useState("");
  const [targetRingId, setTargetRingId] = useState("");
  const [targetStage, setTargetStage] = useState<"DRAFT_INTAKE" | "KNOCKOUT_REVIEW">(
    "KNOCKOUT_REVIEW"
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!candidate) return;
    if (notes.trim().length < 3) {
      setError("Explain what changed (e.g., KPLC upgraded transformer or landlord lowered rent).");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.reopenCandidate(candidate.id, {
        reopen_notes: notes.trim(),
        target_search_ring_id: targetRingId || null,
        target_stage: targetStage,
      });
      setNotes("");
      setTargetRingId("");
      onReopened(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reopen candidate");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(candidate)}
      title="Reopen Graveyard Candidate"
      subtitle={
        candidate
          ? `${candidate.candidate_code} — ${candidate.name}. Prior rejection history is preserved in the audit trail.`
          : undefined
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBanner message={error} />}

        <div>
          <label htmlFor="reopen-stage" className="block text-xs font-medium text-secondary">
            Re-entry Stage
          </label>
          <select
            id="reopen-stage"
            value={targetStage}
            onChange={(e) =>
              setTargetStage(e.target.value as "DRAFT_INTAKE" | "KNOCKOUT_REVIEW")
            }
            className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-sm text-primary focus:border-emerald-500 focus:outline-none"
          >
            <option value="KNOCKOUT_REVIEW">Knockout Review</option>
            <option value="DRAFT_INTAKE">Draft Intake</option>
          </select>
        </div>

        <div>
          <label htmlFor="reopen-ring" className="block text-xs font-medium text-secondary">
            Assign to Search Ring (Optional)
          </label>
          <select
            id="reopen-ring"
            value={targetRingId}
            onChange={(e) => setTargetRingId(e.target.value)}
            className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-sm text-primary focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Keep current Search Ring</option>
            {rings.map((r) => (
              <option key={r.id} value={r.id}>
                {r.ring_code} — {r.name} ({r.status})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="reopen-notes" className="block text-xs font-medium text-secondary">
            What Changed? *
          </label>
          <textarea
            id="reopen-notes"
            rows={3}
            required
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. KPLC commissioned new 315 kVA transformer 40m away; landlord reduced asking rent to KES 80,000/mo."
            className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-sm text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-edge pt-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-edge-strong bg-surface-subtle px-3 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {submitting ? "Reopening..." : "Reopen Candidate"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
