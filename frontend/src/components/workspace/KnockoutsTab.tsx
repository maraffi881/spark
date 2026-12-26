import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Save, ShieldAlert, Skull, XCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { formatDateTime, KNOCKOUT_RULE_META } from "../../lib/domain";
import type {
  CandidateKnockoutsResponse,
  KnockoutCheckResult,
  KnockoutRuleCode,
} from "../../types/api";
import { KnockoutStatusBadge } from "../common/Badges";
import { ErrorBanner } from "../common/EmptyErrorState";

interface KnockoutsTabProps {
  candidateId: string;
  knockouts: CandidateKnockoutsResponse;
  onUpdated: (updated: CandidateKnockoutsResponse) => void;
  onOpenRejectWithReasons: (failedRuleCodes: string[]) => void;
  isGraveyard: boolean;
}

interface DraftRuleState {
  result: KnockoutCheckResult;
  evidence_note: string;
}

export function KnockoutsTab({
  candidateId,
  knockouts,
  onUpdated,
  onOpenRejectWithReasons,
  isGraveyard,
}: KnockoutsTabProps) {
  const { capabilities } = useAuth();
  const [drafts, setDrafts] = useState<Record<KnockoutRuleCode, DraftRuleState>>(
    {} as Record<KnockoutRuleCode, DraftRuleState>
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    const init = {} as Record<KnockoutRuleCode, DraftRuleState>;
    for (const check of knockouts.checks) {
      init[check.rule_code] = {
        result: check.result,
        evidence_note: check.evidence_note ?? "",
      };
    }
    setDrafts(init);
    setDirty(false);
  }, [knockouts]);

  const updateRule = (rule: KnockoutRuleCode, patch: Partial<DraftRuleState>) => {
    setDrafts((prev) => ({
      ...prev,
      [rule]: { ...prev[rule], ...patch },
    }));
    setDirty(true);
    setSavedMsg(null);
  };

  const handleSave = async () => {
    setError(null);
    setSavedMsg(null);

    // Client-side validation for mandatory notes on FAIL / WAIVED_BY_ADMIN
    for (const check of knockouts.checks) {
      const d = drafts[check.rule_code];
      if (!d) continue;
      if (
        (d.result === "FAIL" || d.result === "WAIVED_BY_ADMIN") &&
        d.evidence_note.trim().length < 3
      ) {
        setError(
          `Evidence note is mandatory for "${KNOCKOUT_RULE_META[check.rule_code].title}" when marked ${d.result}.`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const payload = knockouts.checks.map((c) => {
        const d = drafts[c.rule_code] ?? {
          result: c.result,
          evidence_note: c.evidence_note ?? "",
        };
        return {
          rule_code: c.rule_code,
          result: d.result,
          evidence_note: d.evidence_note.trim() || null,
        };
      });
      const updated = await api.upsertKnockouts(candidateId, payload);
      onUpdated(updated);
      setDirty(false);
      setSavedMsg("All 7 Stage 0 knockout checks saved & audited.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save knockouts");
    } finally {
      setSaving(false);
    }
  };

  const failedCodes = knockouts.checks
    .filter((c) => (drafts[c.rule_code]?.result ?? c.result) === "FAIL")
    .map((c) => c.rule_code);

  const passedCount = knockouts.checks.filter((c) => {
    const r = drafts[c.rule_code]?.result ?? c.result;
    return r === "PASS" || r === "WAIVED_BY_ADMIN";
  }).length;

  const canEdit = capabilities.canEditScoresAndKnockouts;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-edge bg-surface p-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-primary">
              Stage 0 Hard Knockouts ({passedCount}/7 Cleared)
            </h2>
            <KnockoutStatusBadge status={knockouts.knockout_status} />
          </div>
          <p className="mt-1 text-xs text-muted">
            All 7 mandatory pass/fail gates must clear before advancing from Knockout Review to
            Scoring or LOI. Admin may apply an audited waiver with written rationale.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {capabilities.canRejectOrReopen && !isGraveyard && (
            <button
              type="button"
              onClick={() => onOpenRejectWithReasons(failedCodes)}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/80"
            >
              <Skull className="h-3.5 w-3.5" />
              Move to Graveyard
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Knockouts"}
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} />}
      {savedMsg && (
        <div
          role="status"
          className="rounded-md border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
        >
          {savedMsg}
        </div>
      )}

      {/* Failed Knockout Action Prompt */}
      {failedCodes.length > 0 && !isGraveyard && capabilities.canRejectOrReopen && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/35 px-4 py-3 text-xs text-rose-800 dark:text-rose-100">
          <div>
            <strong>{failedCodes.length} Hard Knockout Failed:</strong> This candidate is blocked
            from advancing until resolved, waived by Admin, or moved to the Graveyard layer.
          </div>
          <button
            type="button"
            onClick={() => onOpenRejectWithReasons(failedCodes)}
            className="inline-flex items-center gap-1.5 rounded bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Skull className="h-3.5 w-3.5" />
            Move to Graveyard ({failedCodes.length} code{failedCodes.length > 1 ? "s" : ""})
          </button>
        </div>
      )}

      {/* 7-Rule Interactive Checklist */}
      <div className="space-y-2.5">
        {knockouts.checks.map((check, index) => {
          const meta = KNOCKOUT_RULE_META[check.rule_code];
          const draft = drafts[check.rule_code] ?? {
            result: check.result,
            evidence_note: check.evidence_note ?? "",
          };
          const noteRequired = draft.result === "FAIL" || draft.result === "WAIVED_BY_ADMIN";

          return (
            <div
              key={check.rule_code}
              className={`rounded-lg border p-4 transition ${
                draft.result === "FAIL"
                  ? "border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/20"
                  : draft.result === "PASS"
                    ? "border-emerald-300 dark:border-emerald-500/30 bg-surface"
                    : draft.result === "WAIVED_BY_ADMIN"
                      ? "border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-950/20"
                      : "border-edge bg-surface"
              }`}
            >
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-faint">
                      0{index + 1}
                    </span>
                    <h3 className="text-sm font-semibold text-primary">{meta.title}</h3>
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {check.rule_code}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{meta.description}</p>
                  <p className="mt-1 text-[11px] text-faint">
                    Target: <span className="text-secondary">{meta.target}</span>
                    {check.checked_at && (
                      <span className="ml-3 font-mono text-[10px] text-faint">
                        Last checked {formatDateTime(check.checked_at)}
                      </span>
                    )}
                  </p>
                </div>

                {/* Result Selector Buttons */}
                <div
                  className="flex shrink-0 flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={`Result for ${meta.title}`}
                >
                  {(
                    [
                      {
                        val: "PASS" as KnockoutCheckResult,
                        label: "Pass",
                        icon: CheckCircle2,
                        active: "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200",
                      },
                      {
                        val: "FAIL" as KnockoutCheckResult,
                        label: "Fail",
                        icon: XCircle,
                        active: "border-rose-400 bg-rose-50 dark:bg-rose-500/25 text-rose-800 dark:text-rose-200",
                      },
                      {
                        val: "PENDING" as KnockoutCheckResult,
                        label: "Pending",
                        icon: Clock,
                        active: "border-edge-strong bg-slate-200 dark:bg-slate-700 text-primary",
                      },
                    ] as const
                  ).map(({ val, label, icon: Icon, active }) => {
                    const isSelected = draft.result === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => updateRule(check.rule_code, { result: val })}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold transition ${
                          isSelected
                            ? active
                            : "border-edge-strong bg-surface-input text-muted hover:border-edge-strong hover:text-primary"
                        } disabled:cursor-default disabled:opacity-80`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    );
                  })}

                  {(capabilities.canWaiveKnockout || draft.result === "WAIVED_BY_ADMIN") && (
                    <button
                      type="button"
                      disabled={!capabilities.canWaiveKnockout}
                      onClick={() => updateRule(check.rule_code, { result: "WAIVED_BY_ADMIN" })}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold transition ${
                        draft.result === "WAIVED_BY_ADMIN"
                          ? "border-amber-400 bg-amber-50 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200"
                          : "border-edge-strong bg-surface-input text-muted hover:border-amber-500/60 hover:text-amber-700 dark:hover:text-amber-300"
                      } disabled:cursor-default`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Admin Waive
                    </button>
                  )}
                </div>
              </div>

              {/* Mandatory / Evidence Note */}
              <div className="mt-3">
                <label
                  htmlFor={`ko-note-${check.rule_code}`}
                  className="block text-[11px] font-medium text-muted"
                >
                  Verification / Evidence Note{" "}
                  {noteRequired && <span className="text-rose-700 dark:text-rose-400">* (Mandatory)</span>}
                </label>
                {canEdit ? (
                  <input
                    id={`ko-note-${check.rule_code}`}
                    type="text"
                    value={draft.evidence_note}
                    onChange={(e) =>
                      updateRule(check.rule_code, { evidence_note: e.target.value })
                    }
                    placeholder={
                      noteRequired
                        ? "Required: document exact field observation or executive waiver rationale..."
                        : "Optional verification note (e.g., Ardhisasa ref, tape measure area, visual survey)..."
                    }
                    className={`mt-1 w-full rounded-md border bg-surface-input px-3 py-1.5 text-xs text-primary placeholder:text-faint focus:outline-none ${
                      noteRequired && draft.evidence_note.trim().length < 3
                        ? "border-rose-300 dark:border-rose-500/70 focus:border-rose-400"
                        : "border-edge focus:border-emerald-500"
                    }`}
                  />
                ) : (
                  <p className="mt-1 text-xs text-secondary">
                    {draft.evidence_note || <span className="text-faint">No notes recorded.</span>}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
