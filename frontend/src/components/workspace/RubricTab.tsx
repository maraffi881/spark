import { useEffect, useMemo, useState } from "react";
import { HelpCircle, RotateCcw, Save } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import {
  computeScorePreview,
  RUBRIC_CATEGORY_META,
  RUBRIC_CATEGORY_ORDER,
  toNum,
} from "../../lib/domain";
import type {
  CandidateScoresResponse,
  CollectionStage,
  RubricCriterionOut,
  RubricVersionOut,
} from "../../types/api";
import { CompletenessBar, DecisionTierPill } from "../common/Badges";
import { ErrorBanner } from "../common/EmptyErrorState";

interface RubricTabProps {
  candidateId: string;
  rubric: RubricVersionOut;
  scoresResponse: CandidateScoresResponse;
  onSaved: (updated: CandidateScoresResponse) => void;
}

const STAGE_CHIP: Record<CollectionStage, { label: string; cls: string }> = {
  AUTO_ENRICHED: {
    label: "Auto-Enriched",
    cls: "border-sky-300 dark:border-sky-500/35 bg-sky-50 dark:bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
  FIRST_VISIT: {
    label: "1st Visit",
    cls: "border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  },
  TSS: {
    label: "Engineer TSS",
    cls: "border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-300",
  },
};

export function RubricTab({ candidateId, rubric, scoresResponse, onSaved }: RubricTabProps) {
  const { capabilities } = useAuth();
  const [scoreMap, setScoreMap] = useState<Record<string, number>>({});
  const [rationaleMap, setRationaleMap] = useState<Record<string, string>>({});
  const [openAnchorId, setOpenAnchorId] = useState<string | null>(null);
  const [showAllAnchors, setShowAllAnchors] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const hydrateFromServer = () => {
    const sMap: Record<string, number> = {};
    const rMap: Record<string, string> = {};
    for (const s of scoresResponse.scores) {
      sMap[s.criterion_id] = s.score_1_to_5;
      rMap[s.criterion_id] = s.rationale ?? "";
    }
    setScoreMap(sMap);
    setRationaleMap(rMap);
    setDirty(false);
  };

  useEffect(() => {
    hydrateFromServer();
  }, [scoresResponse]);

  const greenThreshold = toNum(rubric.green_threshold) ?? 80;
  const amberThreshold = toNum(rubric.amber_threshold) ?? 65;

  const preview = useMemo(
    () => computeScorePreview(rubric.criteria, scoreMap, greenThreshold, amberThreshold),
    [rubric.criteria, scoreMap, greenThreshold, amberThreshold]
  );

  const savedScore =
    toNum(scoresResponse.final_score) ?? toNum(scoresResponse.provisional_score);
  const previewHeadline = preview.finalScore ?? preview.provisionalScore;
  const scoreDelta =
    savedScore !== null && previewHeadline !== null
      ? Math.round((previewHeadline - savedScore) * 100) / 100
      : null;

  const groupedCriteria = useMemo(() => {
    const map: Record<string, RubricCriterionOut[]> = {};
    for (const cat of RUBRIC_CATEGORY_ORDER) {
      map[cat] = rubric.criteria.filter((c) => c.category_code === cat);
    }
    return map;
  }, [rubric.criteria]);

  const canEdit = capabilities.canEditScoresAndKnockouts;

  const setCriterionScore = (criterionId: string, val: number) => {
    setScoreMap((prev) => ({ ...prev, [criterionId]: val }));
    setDirty(true);
    setSavedMsg(null);
  };

  const setCriterionRationale = (criterionId: string, val: string) => {
    setRationaleMap((prev) => ({ ...prev, [criterionId]: val }));
    setDirty(true);
    setSavedMsg(null);
  };

  const handleSave = async () => {
    const entries = Object.entries(scoreMap).filter(([, v]) => v >= 1 && v <= 5);
    if (entries.length === 0) {
      setError("Select at least one 1–5 criterion score before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await api.upsertCandidateScores(
        candidateId,
        entries.map(([criterion_id, score_1_to_5]) => ({
          criterion_id,
          score_1_to_5,
          rationale: rationaleMap[criterion_id]?.trim() || null,
        }))
      );
      onSaved(updated);
      setDirty(false);
      setSavedMsg("Rubric scores saved and recalculated on server.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save scores");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Live Score Preview Sticky Bar */}
      <div className="sticky top-14 z-10 rounded-lg border border-edge-strong bg-surface-subtle p-4 shadow-lg backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                {preview.finalScore !== null
                  ? "Live Final Score"
                  : "Live Provisional Score"}{" "}
                ({rubric.version_label})
              </p>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-primary tabular-nums">
                  {previewHeadline !== null ? previewHeadline.toFixed(2) : "—"}
                </span>
                <span className="text-xs text-muted">/ 100</span>
                {dirty && scoreDelta !== null && scoreDelta !== 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                      scoreDelta > 0
                        ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                        : "bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300"
                    }`}
                  >
                    {scoreDelta > 0 ? `+${scoreDelta.toFixed(2)}` : scoreDelta.toFixed(2)} unsaved
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <DecisionTierPill tier={preview.tier} size="md" />
              <span className="font-mono text-[10px] text-muted">
                Green ≥{greenThreshold} · Amber ≥{amberThreshold}
              </span>
            </div>

            <div className="w-44">
              <div className="flex justify-between text-[11px]">
                <span className="text-muted">Completeness</span>
                <span className="font-mono font-semibold text-primary">
                  {preview.scoredCount}/{preview.totalCount} ({Math.round(preview.completenessPct)}
                  %)
                </span>
              </div>
              <div className="mt-1">
                <CompletenessBar pct={preview.completenessPct} tier={preview.tier} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllAnchors((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                showAllAnchors
                  ? "border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                  : "border-edge-strong bg-surface text-secondary hover:text-primary"
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {showAllAnchors ? "Hide 1/3/5 Anchors" : "Show All 1/3/5 Anchors"}
            </button>

            {canEdit && dirty && (
              <button
                type="button"
                onClick={hydrateFromServer}
                className="inline-flex items-center gap-1 rounded-md border border-edge-strong bg-surface px-2.5 py-1.5 text-xs text-secondary hover:text-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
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
                {saving ? "Saving..." : "Save Rubric Scores"}
              </button>
            )}
          </div>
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

      {/* Categories A – E */}
      {RUBRIC_CATEGORY_ORDER.map((catCode) => {
        const meta = RUBRIC_CATEGORY_META[catCode];
        const items = groupedCriteria[catCode] ?? [];
        const catTotal = preview.categoryTotals[catCode];

        return (
          <section
            key={catCode}
            className="overflow-hidden rounded-lg border border-edge bg-surface"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge bg-surface px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 items-center justify-center rounded bg-surface-subtle font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {meta.letter}
                </span>
                <h3 className="text-sm font-semibold text-primary">{meta.label}</h3>
                <span className="rounded border border-edge-strong bg-surface-input px-2 py-0.5 font-mono text-[11px] text-secondary">
                  Weight: {catTotal.maxCategory.toFixed(0)}%
                </span>
              </div>
              <div className="font-mono text-xs text-secondary tabular-nums">
                Earned:{" "}
                <strong className="text-primary">{catTotal.earned.toFixed(2)}</strong> /{" "}
                {catTotal.maxCategory.toFixed(0)} pts
              </div>
            </div>

            <div className="divide-y divide-edge-subtle">
              {items.map((crit) => {
                const selected = scoreMap[crit.id];
                const weight = toNum(crit.weight_points) ?? 0;
                const earnedPts = selected ? (selected / 5) * weight : null;
                const stageMeta = STAGE_CHIP[crit.collection_stage];
                const anchorsVisible = showAllAnchors || openAnchorId === crit.id;

                return (
                  <div key={crit.id} className="p-4">
                    <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-primary">
                            {crit.display_name}
                          </span>
                          <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                            {weight.toFixed(0)} pts
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${stageMeta.cls}`}
                          >
                            {stageMeta.label}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenAnchorId((curr) => (curr === crit.id ? null : crit.id))
                            }
                            aria-expanded={anchorsVisible}
                            className="group relative inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface-hover hover:text-emerald-700 dark:hover:text-emerald-300"
                            title={`1: ${crit.anchor_1_desc}\n3: ${crit.anchor_3_desc}\n5: ${crit.anchor_5_desc}`}
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>1/3/5 Guide</span>
                          </button>
                        </div>
                      </div>

                      {/* 1–5 Selector Buttons + Earned Points */}
                      <div className="flex items-center gap-3">
                        <div
                          className="inline-flex items-center gap-1"
                          role="group"
                          aria-label={`Score 1 to 5 for ${crit.display_name}`}
                        >
                          {[1, 2, 3, 4, 5].map((n) => {
                            const isSelected = selected === n;
                            const tooltip =
                              n === 1
                                ? `1 (Poor): ${crit.anchor_1_desc}`
                                : n === 3
                                  ? `3 (Acceptable): ${crit.anchor_3_desc}`
                                  : n === 5
                                    ? `5 (Ideal): ${crit.anchor_5_desc}`
                                    : n === 2
                                      ? "2 (Below Acceptable)"
                                      : "4 (Strong)";
                            const activeColor =
                              n >= 4
                                ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950"
                                : n === 3
                                  ? "border-amber-500 bg-amber-400 text-slate-950"
                                  : "border-rose-500 bg-rose-600 text-white dark:border-rose-400 dark:bg-rose-500";
                            return (
                              <button
                                key={n}
                                type="button"
                                disabled={!canEdit}
                                title={tooltip}
                                onClick={() => setCriterionScore(crit.id, n)}
                                className={`h-8 w-8 cursor-pointer rounded border font-mono text-xs font-bold transition ${
                                  isSelected
                                    ? activeColor
                                    : "border-edge-strong bg-surface-input text-secondary hover:border-emerald-500/60 hover:text-primary"
                                } disabled:cursor-default disabled:opacity-80`}
                              >
                                {n}
                              </button>
                            );
                          })}
                        </div>
                        <div className="w-16 text-right font-mono text-xs tabular-nums">
                          {earnedPts !== null ? (
                            <span className="font-semibold text-primary">
                              {earnedPts.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                          <span className="text-faint">/{weight.toFixed(0)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Expandable 1 / 3 / 5 Anchor Tooltip Card */}
                    {anchorsVisible && (
                      <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-md border border-edge bg-surface-subtle p-2.5 text-[11px] md:grid-cols-3">
                        <div className="rounded border border-rose-200 bg-rose-50 p-2 dark:border-rose-500/25 dark:bg-rose-950/20">
                          <span className="font-mono font-bold text-rose-800 dark:text-rose-300">
                            1 — Poor
                          </span>
                          <p className="mt-0.5 text-secondary">{crit.anchor_1_desc}</p>
                        </div>
                        <div className="rounded border border-amber-200 bg-amber-50 p-2 dark:border-amber-500/25 dark:bg-amber-950/20">
                          <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                            3 — Acceptable
                          </span>
                          <p className="mt-0.5 text-secondary">{crit.anchor_3_desc}</p>
                        </div>
                        <div className="rounded border border-emerald-200 bg-emerald-50 p-2 dark:border-emerald-500/25 dark:bg-emerald-950/20">
                          <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300">
                            5 — Ideal
                          </span>
                          <p className="mt-0.5 text-secondary">{crit.anchor_5_desc}</p>
                        </div>
                      </div>
                    )}

                    {/* Evidence Rationale Note */}
                    <div className="mt-2.5">
                      {canEdit ? (
                        <input
                          type="text"
                          value={rationaleMap[crit.id] ?? ""}
                          onChange={(e) => setCriterionRationale(crit.id, e.target.value)}
                          aria-label={`Evidence rationale for ${crit.display_name}`}
                          placeholder="Evidence rationale (e.g., 42m to 315 kVA KPLC pole, corner plot on Mwiki Rd)..."
                          className="w-full rounded border border-edge bg-surface-subtle px-2.5 py-1.5 text-xs text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
                        />
                      ) : (
                        rationaleMap[crit.id] && (
                          <p className="text-xs text-muted">Note: {rationaleMap[crit.id]}</p>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
