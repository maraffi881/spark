import { useState } from "react";
import { ArrowRight, Check, RotateCcw, Skull } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api, ApiError } from "../../lib/api";
import { ALLOWED_NEXT_STAGES, LINEAR_STAGES, STAGE_LABELS } from "../../lib/domain";
import type { CandidateStage, SiteCandidateResponse } from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";

interface StageStepperProps {
  candidate: SiteCandidateResponse;
  onTransitioned: (updated: SiteCandidateResponse) => void;
  onOpenReject: () => void;
  onOpenReopen: () => void;
}

export function StageStepper({
  candidate,
  onTransitioned,
  onOpenReject,
  onOpenReopen,
}: StageStepperProps) {
  const { capabilities } = useAuth();
  const [transitioningTo, setTransitioningTo] = useState<CandidateStage | null>(null);
  const [gateError, setGateError] = useState<{ message: string; details?: string[] } | null>(null);
  const [inventoryIdInput, setInventoryIdInput] = useState(
    candidate.inventory_site_id ?? `VB-${candidate.candidate_code}`
  );

  const currentIdx = LINEAR_STAGES.findIndex((s) => s.stage === candidate.stage);
  const isGraveyard = candidate.stage === "REJECTED_GRAVEYARD";
  const isReserve = candidate.stage === "RESERVE_BACKUP";
  const nextStages = ALLOWED_NEXT_STAGES[candidate.stage] ?? [];
  const allowedNextForUser = nextStages.filter((st) => capabilities.canTransitionTo(st));

  const handleTransition = async (target: CandidateStage) => {
    setTransitioningTo(target);
    setGateError(null);
    try {
      const res = await api.transitionCandidate(candidate.id, {
        target_stage: target,
        inventory_site_id:
          target === "GRADUATED_TO_INVENTORY" ? inventoryIdInput.trim() || undefined : undefined,
      });
      onTransitioned(res.candidate);
    } catch (err) {
      if (err instanceof ApiError) {
        setGateError({ message: err.message, details: err.gateFailures });
      } else {
        setGateError({
          message: err instanceof Error ? err.message : "Stage transition failed",
        });
      }
    } finally {
      setTransitioningTo(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Horizontal Stage Stepper */}
      <div className="overflow-x-auto pb-1">
        <ol className="flex min-w-[680px] items-center gap-1" aria-label="Candidate lifecycle stage">
          {LINEAR_STAGES.map((step, idx) => {
            const isCompleted = currentIdx > idx;
            const isCurrent = currentIdx === idx;
            return (
              <li key={step.stage} className="flex flex-1 items-center">
                <div
                  className={`flex w-full items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition ${
                    isCurrent
                      ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 ring-1 ring-emerald-500/30"
                      : isCompleted
                        ? "border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300"
                        : "border-edge bg-surface text-faint"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                      isCurrent
                        ? "bg-emerald-400 text-slate-950"
                        : isCompleted
                          ? "bg-emerald-50 dark:bg-emerald-500/30 text-emerald-800 dark:text-emerald-200"
                          : "bg-surface-subtle text-faint"
                    }`}
                  >
                    {isCompleted ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                  </span>
                  <span className="truncate">{step.shortLabel}</span>
                </div>
                {idx < LINEAR_STAGES.length - 1 && (
                  <div
                    className={`mx-0.5 h-px w-2 shrink-0 ${
                      isCompleted ? "bg-emerald-500/60" : "bg-surface-subtle"
                    }`}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* Special Side-State Banners */}
      {isGraveyard && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <Skull className="h-4 w-4 text-rose-700 dark:text-rose-400" />
            <span>
              <strong>Graveyard Lot:</strong>{" "}
              {(candidate.graveyard_reason_codes ?? []).join(", ") || "Rejected"} —{" "}
              {candidate.graveyard_notes}
            </span>
          </div>
          {capabilities.canRejectOrReopen && (
            <button
              type="button"
              onClick={onOpenReopen}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen Candidate
            </button>
          )}
        </div>
      )}

      {isReserve && (
        <div className="rounded-md border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <strong>Reserve Backup:</strong> Held as commercial leverage inside this Search Ring. Can
          be promoted back to Shortlisted or LOI Signed if the primary finalist stalls.
        </div>
      )}

      {/* Stage Transition Controls (hidden for VIEWER) */}
      {!capabilities.isViewer && (allowedNextForUser.length > 0 || !isGraveyard) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {allowedNextForUser.map((target) => (
              <div key={target} className="inline-flex items-center gap-2">
                {target === "GRADUATED_TO_INVENTORY" && (
                  <input
                    type="text"
                    value={inventoryIdInput}
                    onChange={(e) => setInventoryIdInput(e.target.value)}
                    aria-label="Inventory Site ID"
                    placeholder="VB-KE-NBO-002"
                    className="w-44 rounded border border-edge-strong bg-surface-input px-2 py-1 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                  />
                )}
                <button
                  type="button"
                  disabled={transitioningTo !== null}
                  onClick={() => void handleTransition(target)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                    target === "RESERVE_BACKUP"
                      ? "border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/70"
                      : "bg-emerald-600 text-white hover:bg-emerald-500"
                  }`}
                >
                  <span>
                    {transitioningTo === target
                      ? "Validating Gate..."
                      : `Advance → ${STAGE_LABELS[target]}`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {capabilities.canRejectOrReopen &&
            !isGraveyard &&
            candidate.stage !== "GRADUATED_TO_INVENTORY" && (
              <button
                type="button"
                onClick={onOpenReject}
                className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/35 px-3 py-1.5 text-xs font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/70"
              >
                <Skull className="h-3.5 w-3.5" />
                Move to Graveyard
              </button>
            )}
        </div>
      )}

      {/* Stage-Gate Validation Error Details */}
      {gateError && (
        <ErrorBanner message={gateError.message} details={gateError.details} />
      )}
    </div>
  );
}
