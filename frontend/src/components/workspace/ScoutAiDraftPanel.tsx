import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  Play,
  RefreshCw,
  Sparkles,
  Wand2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { formatDateTime, maskLandlordPii, toNum } from "../../lib/domain";
import type {
  ScoutSubmissionResponse,
  SiteCandidateResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";

interface ScoutAiDraftPanelProps {
  candidate: SiteCandidateResponse;
  submissions: ScoutSubmissionResponse[];
  onApplied: () => Promise<void>;
}

function SubmissionReviewCard({
  candidate,
  submission,
  onApplied,
}: {
  candidate: SiteCandidateResponse;
  submission: ScoutSubmissionResponse;
  onApplied: () => Promise<void>;
}) {
  const { capabilities } = useAuth();
  const ai = submission.ai_extracted_payload ?? {};

  const [landlordName, setLandlordName] = useState(
    typeof ai.landlord_name === "string" ? ai.landlord_name : ""
  );
  const [landlordPhone, setLandlordPhone] = useState(
    typeof ai.landlord_phone === "string" ? ai.landlord_phone : ""
  );
  const [askingRent, setAskingRent] = useState(
    ai.asking_rent_kes !== null && ai.asking_rent_kes !== undefined
      ? String(ai.asking_rent_kes)
      : ""
  );
  const [estimatedSqm, setEstimatedSqm] = useState(
    ai.estimated_sqm !== null && ai.estimated_sqm !== undefined
      ? String(ai.estimated_sqm)
      : ""
  );
  const [observations, setObservations] = useState(
    typeof ai.observations === "string"
      ? ai.observations
      : submission.voice_transcript ?? ""
  );
  const [applyRiskFlags, setApplyRiskFlags] = useState(false);
  const [advanceStage, setAdvanceStage] = useState(candidate.stage === "DRAFT_INTAKE");

  const [applying, setApplying] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const riskFlags = Array.isArray(ai.risk_flags)
    ? ai.risk_flags.map((f) => String(f))
    : [];
  const provider = typeof ai.provider === "string" ? ai.provider : "stub_fallback";
  const confidence = typeof ai.confidence === "number" ? Math.round(ai.confidence * 100) : null;

  const handleLoadAudio = async () => {
    if (!submission.voice_media_id || audioUrl) return;
    setLoadingAudio(true);
    try {
      const blob = await api.fetchMediaBlob(submission.voice_media_id);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load voice recording");
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleReprocessAi = async () => {
    setReprocessing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await api.reprocessSubmissionAi(submission.id);
      const nextAi = updated.ai_extracted_payload ?? {};
      setLandlordName(typeof nextAi.landlord_name === "string" ? nextAi.landlord_name : "");
      setLandlordPhone(typeof nextAi.landlord_phone === "string" ? nextAi.landlord_phone : "");
      setAskingRent(
        nextAi.asking_rent_kes !== null && nextAi.asking_rent_kes !== undefined
          ? String(nextAi.asking_rent_kes)
          : ""
      );
      setEstimatedSqm(
        nextAi.estimated_sqm !== null && nextAi.estimated_sqm !== undefined
          ? String(nextAi.estimated_sqm)
          : ""
      );
      setObservations(
        typeof nextAi.observations === "string"
          ? nextAi.observations
          : updated.voice_transcript ?? ""
      );
      setSuccessMsg("Voice AI extraction refreshed.");
      await onApplied();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reprocess voice AI");
    } finally {
      setReprocessing(false);
    }
  };

  const handleApplyDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplying(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.applyAiDraft(submission.id, {
        landlord_name: landlordName.trim() || null,
        landlord_phone: landlordPhone.trim() || null,
        asking_rent_kes: askingRent ? Number(askingRent) : null,
        estimated_sqm: estimatedSqm ? Number(estimatedSqm) : null,
        observations: observations.trim() || null,
        risk_flags: riskFlags,
        apply_risk_flags_to_knockouts: applyRiskFlags,
        advance_to_knockout_review: advanceStage,
      });
      setSuccessMsg(
        `AI Draft applied to ${res.candidate.candidate_code}` +
          (res.landlord_org_created ? " (new landlord organization created)" : "") +
          (res.knockouts_flagged.length > 0
            ? ` · ${res.knockouts_flagged.length} knockout(s) flagged`
            : "") +
          "."
      );
      await onApplied();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply AI draft");
    } finally {
      setApplying(false);
    }
  };

  return (
    <article className="space-y-4 rounded-lg border border-edge bg-surface p-4">
      {/* Header metadata */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-edge pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
              <Sparkles className="h-3 w-3" />
              {submission.channel}
            </span>
            <span
              className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                submission.review_status === "VERIFIED"
                  ? "bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                  : submission.review_status === "DISCARDED"
                    ? "bg-surface-subtle text-muted"
                    : "bg-amber-50 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200"
              }`}
            >
              {submission.review_status}
            </span>
            <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[10px] text-secondary">
              AI: {provider}
              {confidence !== null ? ` · ${confidence}%` : ""}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-secondary">
            Submitted by{" "}
            <strong className="text-primary">{submission.submitted_by_name ?? "Field Scout"}</strong>
            {submission.captured_offline_at && (
              <> · Captured {formatDateTime(submission.captured_offline_at)}</>
            )}
            {submission.gps_accuracy_m !== null && (
              <> · GPS ±{toNum(submission.gps_accuracy_m)?.toFixed(1)} m</>
            )}
          </p>
        </div>

        {capabilities.canWritePipeline && (
          <button
            type="button"
            disabled={reprocessing}
            onClick={() => void handleReprocessAi()}
            className="inline-flex items-center gap-1.5 rounded-md border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs font-semibold text-primary hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reprocessing ? "animate-spin" : ""}`} />
            Re-run AI Extraction
          </button>
        )}
      </div>

      {/* Missing Items Warnings */}
      {submission.missing_items.length > 0 && (
        <div className="rounded-md border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
          <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Missing / Flagged Intake Items
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {submission.missing_items.map((item) => (
              <span
                key={item}
                className="rounded border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 font-mono text-[10px] text-amber-900 dark:text-amber-200"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Voice Recording Player & Transcript */}
      <div className="space-y-2 rounded-md border border-edge bg-surface-input p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Mic className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            Voice Note &amp; English/Swahili Transcript
          </span>
          {submission.voice_media_id && !audioUrl && (
            <button
              type="button"
              disabled={loadingAudio}
              onClick={() => void handleLoadAudio()}
              className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25"
            >
              <Play className="h-3 w-3" />
              {loadingAudio ? "Loading audio..." : "Play Voice Recording"}
            </button>
          )}
        </div>

        {audioUrl && <audio controls src={audioUrl} className="w-full" />}

        <p className="text-xs leading-relaxed text-primary">
          {submission.voice_transcript || "No transcript captured for this submission."}
        </p>

        {riskFlags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-edge pt-2">
            <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-300">Extracted Risk Flags:</span>
            {riskFlags.map((flag) => (
              <span
                key={flag}
                className="rounded border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-800 dark:text-rose-200"
              >
                {flag}
              </span>
            ))}
          </div>
        )}
      </div>

      {error && <ErrorBanner message={error} />}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          {successMsg}
        </div>
      )}

      {/* Review & Apply AI Draft Form */}
      {capabilities.canWritePipeline ? (
        <form onSubmit={handleApplyDraft} className="space-y-3 border-t border-edge pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Review &amp; Apply AI Draft to Candidate
            </h3>
            {submission.review_status === "VERIFIED" && (
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400">Already verified &amp; applied</span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor={`ai-landlord-${submission.id}`}
                className="block text-[11px] text-muted"
              >
                Landlord Name
              </label>
              <input
                id={`ai-landlord-${submission.id}`}
                type="text"
                value={landlordName}
                onChange={(e) => setLandlordName(e.target.value)}
                placeholder="e.g., Josephine Wambui"
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor={`ai-phone-${submission.id}`}
                className="block text-[11px] text-muted"
              >
                Landlord Phone
              </label>
              <input
                id={`ai-phone-${submission.id}`}
                type="text"
                value={landlordPhone}
                onChange={(e) => setLandlordPhone(e.target.value)}
                placeholder="+2547..."
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor={`ai-rent-${submission.id}`}
                className="block text-[11px] text-muted"
              >
                Asking Rent (KES/mo)
              </label>
              <input
                id={`ai-rent-${submission.id}`}
                type="number"
                min={0}
                value={askingRent}
                onChange={(e) => setAskingRent(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor={`ai-sqm-${submission.id}`}
                className="block text-[11px] text-muted"
              >
                Estimated Area (m²)
              </label>
              <input
                id={`ai-sqm-${submission.id}`}
                type="number"
                min={0}
                value={estimatedSqm}
                onChange={(e) => setEstimatedSqm(e.target.value)}
                className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`ai-obs-${submission.id}`}
              className="block text-[11px] text-muted"
            >
              Observations / Address Summary
            </label>
            <textarea
              id={`ai-obs-${submission.id}`}
              rows={2}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="mt-1 w-full rounded border border-edge-strong bg-surface-input px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-secondary">
              {riskFlags.length > 0 && (
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={applyRiskFlags}
                    onChange={(e) => setApplyRiskFlags(e.target.checked)}
                    className="accent-rose-500"
                  />
                  Flag matching Stage 0 Knockouts
                </label>
              )}
              {candidate.stage === "DRAFT_INTAKE" && (
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={advanceStage}
                    onChange={(e) => setAdvanceStage(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  Advance stage to Knockout Review
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={applying}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {applying ? "Applying AI Draft..." : "Review & Apply AI Draft"}
            </button>
          </div>
        </form>
      ) : (
        <dl className="grid grid-cols-2 gap-3 border-t border-edge pt-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-[11px] text-muted">Landlord</dt>
            <dd className="font-medium text-primary">
              {maskLandlordPii(landlordName || null, capabilities.isViewer)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">Phone</dt>
            <dd className="font-mono text-secondary">
              {maskLandlordPii(landlordPhone || null, capabilities.isViewer, "••••••••••")}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">Asking Rent</dt>
            <dd className="font-mono text-primary">
              {askingRent ? `KES ${Number(askingRent).toLocaleString()}/mo` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">Estimated Area</dt>
            <dd className="font-mono text-primary">{estimatedSqm ? `${estimatedSqm} m²` : "—"}</dd>
          </div>
        </dl>
      )}
    </article>
  );
}

export function ScoutAiDraftPanel({
  candidate,
  submissions,
  onApplied,
}: ScoutAiDraftPanelProps) {
  if (submissions.length === 0) {
    return (
      <div className="rounded-lg border border-edge bg-surface p-8 text-center">
        <Mic className="mx-auto h-8 w-8 text-faint" />
        <h3 className="mt-2 text-sm font-semibold text-primary">
          No Mobile Scout Submissions Attached
        </h3>
        <p className="mt-1 text-xs text-muted">
          Field surveys synced from the offline-first <span className="font-mono">/scout</span> PWA
          appear here with voice transcripts and 1-click AI draft review.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {submissions.map((sub) => (
        <SubmissionReviewCard
          key={sub.id}
          candidate={candidate}
          submission={sub}
          onApplied={onApplied}
        />
      ))}
    </div>
  );
}
