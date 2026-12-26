import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Award, ChevronDown, ChevronUp, DollarSign, FileText, GitCompare } from "lucide-react";
import { api } from "../../lib/api";
import {
  formatCurrency,
  RUBRIC_CATEGORY_META,
  RUBRIC_CATEGORY_ORDER,
  toNum,
} from "../../lib/domain";
import type {
  CandidateScoresResponse,
  ComparisonMemoResponse,
  CostDeltaBreakdownOut,
  RubricCategoryCode,
  RubricVersionOut,
  SiteCandidateResponse,
} from "../../types/api";
import {
  CompletenessBar,
  DecisionTierPill,
  KnockoutStatusBadge,
  StageBadge,
} from "../common/Badges";
import { EmptyState, ErrorBanner, LoadingBlock } from "../common/EmptyErrorState";
import { ExecutiveMemoModal } from "./ExecutiveMemoModal";

interface RingComparatorProps {
  ringId: string;
  ringCode?: string;
  ringName?: string;
  highlightCandidateId?: string;
}

interface CandidateComparisonBundle {
  candidate: SiteCandidateResponse;
  scores: CandidateScoresResponse;
  costDelta: CostDeltaBreakdownOut;
}

export function RingComparator({
  ringId,
  ringCode,
  ringName,
  highlightCandidateId,
}: RingComparatorProps) {
  const [rubric, setRubric] = useState<RubricVersionOut | null>(null);
  const [bundles, setBundles] = useState<CandidateComparisonBundle[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCriteriaMatrix, setShowCriteriaMatrix] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [memo, setMemo] = useState<ComparisonMemoResponse | null>(null);
  const [memoLoading, setMemoLoading] = useState(false);
  const [memoError, setMemoError] = useState<string | null>(null);

  const handleGenerateMemo = async () => {
    if (selectedIds.length < 2) return;
    setMemoLoading(true);
    setMemoError(null);
    try {
      const res = await api.generateComparisonMemo(ringId, selectedIds);
      setMemo(res);
    } catch (err) {
      setMemoError(err instanceof Error ? err.message : "Failed to generate executive memo");
    } finally {
      setMemoLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      api.getActiveRubric(),
      api.listCandidates({ search_ring_id: ringId, include_graveyard: true }),
    ])
      .then(async ([activeRubric, cands]) => {
        if (cancelled) return;
        setRubric(activeRubric);
        const detailed = await Promise.all(
          cands.map(async (c) => {
            const [scores, costDelta] = await Promise.all([
              api.getCandidateScores(c.id),
              api.getCostDelta(c.id),
            ]);
            return { candidate: c, scores, costDelta };
          })
        );
        if (cancelled) return;
        // Sort: non-graveyard first, then highest score
        detailed.sort((a, b) => {
          const aGy = a.candidate.stage === "REJECTED_GRAVEYARD" ? 1 : 0;
          const bGy = b.candidate.stage === "REJECTED_GRAVEYARD" ? 1 : 0;
          if (aGy !== bGy) return aGy - bGy;
          const aScore =
            toNum(a.candidate.final_score) ?? toNum(a.candidate.provisional_score) ?? -1;
          const bScore =
            toNum(b.candidate.final_score) ?? toNum(b.candidate.provisional_score) ?? -1;
          return bScore - aScore;
        });
        setBundles(detailed);
        // Default select up to 5 (preferring active non-graveyard candidates)
        const activeFirst = detailed
          .filter((d) => d.candidate.stage !== "REJECTED_GRAVEYARD")
          .map((d) => d.candidate.id);
        const defaults = (activeFirst.length >= 2 ? activeFirst : detailed.map((d) => d.candidate.id)).slice(
          0,
          5
        );
        if (highlightCandidateId && !defaults.includes(highlightCandidateId)) {
          defaults.unshift(highlightCandidateId);
        }
        setSelectedIds(defaults.slice(0, 5));
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Failed to load ring comparator");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ringId, highlightCandidateId]);

  const compared = useMemo(
    () => bundles.filter((b) => selectedIds.includes(b.candidate.id)),
    [bundles, selectedIds]
  );

  const bestScoreId = useMemo(() => {
    let bestId: string | null = null;
    let bestVal = -1;
    for (const b of compared) {
      const val = toNum(b.scores.final_score) ?? toNum(b.scores.provisional_score);
      if (val !== null && val > bestVal) {
        bestVal = val;
        bestId = b.candidate.id;
      }
    }
    return bestId;
  }, [compared]);

  const lowestCost = useMemo(() => {
    let minLocal: number | null = null;
    let minUsd: number | null = null;
    let minId: string | null = null;
    for (const b of compared) {
      const local = toNum(b.costDelta.cost_delta_3yr_local);
      const usd = toNum(b.costDelta.cost_delta_3yr_usd);
      if (local !== null && local > 0 && (minLocal === null || local < minLocal)) {
        minLocal = local;
        minUsd = usd;
        minId = b.candidate.id;
      }
    }
    return { minLocal, minUsd, minId };
  }, [compared]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  };

  if (loading) return <LoadingBlock rows={5} label="Loading ring candidates for comparison" />;
  if (error) return <ErrorBanner message={error} />;

  if (bundles.length < 2) {
    return (
      <EmptyState
        icon={<GitCompare className="h-8 w-8" />}
        title="Need at least 2 candidates to compare"
        description={`This Search Ring currently has ${bundles.length} candidate lot. Scout 2–5 competing plots inside the ring to compare Total Score, Category A–E breakdown, and 3-Year Site Cost Delta side-by-side.`}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Candidate Picker Bar (2–5 candidates) */}
      <div className="rounded-lg border border-edge bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-primary">
              Search Ring Side-by-Side Comparator
              {ringCode && (
                <span className="ml-2 font-mono text-xs text-emerald-700 dark:text-emerald-400">{ringCode}</span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {ringName ? `${ringName} — ` : ""}Select 2–5 candidates to compare Score, Category A–E
              weights, and 3-Year Site Cost Delta (KES & USD).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs text-muted">
              Comparing {compared.length} / {Math.min(5, bundles.length)} max
            </span>
            <button
              type="button"
              onClick={() => void handleGenerateMemo()}
              disabled={memoLoading || compared.length < 2}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {memoLoading ? "Generating Memo..." : "Generate Executive Memo"}
            </button>
          </div>
        </div>

        {memoError && (
          <div className="mt-3">
            <ErrorBanner message={memoError} />
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {bundles.map((b) => {
            const active = selectedIds.includes(b.candidate.id);
            const score = toNum(b.scores.final_score) ?? toNum(b.scores.provisional_score);
            return (
              <button
                key={b.candidate.id}
                type="button"
                onClick={() => toggleSelect(b.candidate.id)}
                className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition ${
                  active
                    ? "border-emerald-300 dark:border-emerald-500/60 bg-emerald-50 dark:bg-emerald-500/15 text-primary"
                    : "border-edge-strong bg-surface-input text-muted hover:border-edge-strong hover:text-primary"
                }`}
              >
                <span className="font-mono font-semibold">{b.candidate.candidate_code}</span>
                <span className="max-w-[140px] truncate">{b.candidate.name}</span>
                <span className="font-mono text-[11px] text-secondary">
                  {score !== null ? score.toFixed(1) : "—"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Side-by-Side Comparison Matrix */}
      <div className="overflow-x-auto rounded-lg border border-edge bg-surface">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-edge bg-surface-subtle">
              <th className="w-52 px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Metric / Dimension
              </th>
              {compared.map((b) => {
                const isTopScore = b.candidate.id === bestScoreId;
                const isLowestCost = b.candidate.id === lowestCost.minId;
                return (
                  <th
                    key={b.candidate.id}
                    className={`min-w-[200px] border-l border-edge px-4 py-3 align-top ${
                      b.candidate.id === highlightCandidateId ? "bg-emerald-50 dark:bg-emerald-950/20" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to={`/candidates/${b.candidate.id}`}
                        className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        {b.candidate.candidate_code}
                      </Link>
                      <DecisionTierPill tier={b.scores.decision_tier} size="xs" />
                    </div>
                    <p className="mt-1 text-sm font-semibold text-primary">{b.candidate.name}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {isTopScore && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                          <Award className="h-3 w-3" />
                          Top Score
                        </span>
                      )}
                      {isLowestCost && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-50 dark:bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-300">
                          <DollarSign className="h-3 w-3" />
                          Lowest 3-Yr Cost
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-edge-subtle">
            {/* Stage & Knockouts */}
            <tr>
              <td className="px-4 py-2.5 font-medium text-muted">Stage & Knockouts</td>
              {compared.map((b) => (
                <td key={b.candidate.id} className="border-l border-edge px-4 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    <StageBadge stage={b.candidate.stage} />
                    <KnockoutStatusBadge status={b.candidate.knockout_status} />
                  </div>
                </td>
              ))}
            </tr>

            {/* Total Score */}
            <tr className="bg-surface-subtle">
              <td className="px-4 py-3 font-semibold text-primary">Total Rubric Score</td>
              {compared.map((b) => {
                const isFinal = b.scores.final_score !== null;
                const score = toNum(b.scores.final_score) ?? toNum(b.scores.provisional_score);
                const comp = toNum(b.scores.score_completeness_pct) ?? 0;
                return (
                  <td key={b.candidate.id} className="border-l border-edge px-4 py-3">
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-lg font-bold text-primary tabular-nums">
                        {score !== null ? score.toFixed(2) : "—"}
                      </span>
                      <span className="text-[10px] uppercase text-muted">
                        {isFinal ? "Final" : "Provisional"} · {Math.round(comp)}%
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <CompletenessBar pct={comp} tier={b.scores.decision_tier} />
                    </div>
                  </td>
                );
              })}
            </tr>

            {/* 3-YEAR SITE COST DELTA (KES & USD) */}
            <tr className="bg-emerald-50 dark:bg-emerald-950/15">
              <td className="px-4 py-3">
                <div className="font-semibold text-primary">3-Year Site Cost Delta</div>
                <div className="text-[10px] text-muted">CapEx Deltas + 36m Net Rent</div>
              </td>
              {compared.map((b) => {
                const local = toNum(b.costDelta.cost_delta_3yr_local);
                const usd = toNum(b.costDelta.cost_delta_3yr_usd);
                const diffLocal =
                  local !== null && lowestCost.minLocal !== null ? local - lowestCost.minLocal : null;
                const diffUsd =
                  usd !== null && lowestCost.minUsd !== null ? usd - lowestCost.minUsd : null;

                return (
                  <td key={b.candidate.id} className="border-l border-edge px-4 py-3">
                    <div className="font-mono text-sm font-bold text-primary tabular-nums">
                      {formatCurrency(local, b.costDelta.currency_code)}
                    </div>
                    <div className="font-mono text-xs text-emerald-800 dark:text-emerald-300 tabular-nums">
                      {formatCurrency(usd, "USD")}
                    </div>
                    {diffLocal !== null && diffLocal > 0 && (
                      <div className="mt-1 inline-block rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-900 dark:text-amber-300">
                        +{formatCurrency(diffLocal, b.costDelta.currency_code, true)} (+
                        {formatCurrency(diffUsd, "USD")}) vs lowest
                      </div>
                    )}
                    {b.candidate.id === lowestCost.minId && (
                      <div className="mt-1 inline-block rounded bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:text-emerald-300">
                        Baseline (Lowest 3-Yr Cost)
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Cost Delta Sub-Rows */}
            <tr>
              <td className="px-4 py-2 text-muted">↳ 36-Month Net Rent</td>
              {compared.map((b) => (
                <td
                  key={b.candidate.id}
                  className="border-l border-edge px-4 py-2 font-mono text-primary tabular-nums"
                >
                  <div>{formatCurrency(b.costDelta.rent_36m_local, b.costDelta.currency_code)}</div>
                  <div className="text-[10px] text-faint">
                    {formatCurrency(b.costDelta.monthly_base_rent, b.costDelta.currency_code)}/mo ·{" "}
                    {b.costDelta.rent_free_grace_months}m grace
                    {b.costDelta.escalation_pct ? ` · +${b.costDelta.escalation_pct}% esc` : ""}
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-4 py-2 text-muted">↳ Extra Civil + Grid + Solar CapEx</td>
              {compared.map((b) => {
                const civil = toNum(b.costDelta.extra_civil_capex) ?? 0;
                const grid = toNum(b.costDelta.grid_tiein_capex) ?? 0;
                const solar = toNum(b.costDelta.solar_bess_delta_capex) ?? 0;
                const totalCapex = civil + grid + solar;
                return (
                  <td
                    key={b.candidate.id}
                    className="border-l border-edge px-4 py-2 font-mono text-primary tabular-nums"
                  >
                    <div>{formatCurrency(totalCapex, b.costDelta.currency_code)}</div>
                    <div className="text-[10px] text-faint">
                      Civil {formatCurrency(civil, b.costDelta.currency_code, true)} · Grid{" "}
                      {formatCurrency(grid, b.costDelta.currency_code, true)}
                    </div>
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="px-4 py-2 text-muted">Usable Footprint & Partner</td>
              {compared.map((b) => (
                <td key={b.candidate.id} className="border-l border-edge px-4 py-2">
                  <span className="font-mono text-primary">
                    {toNum(b.candidate.usable_area_sqm) !== null
                      ? `${toNum(b.candidate.usable_area_sqm)} m²`
                      : "—"}
                  </span>
                  {b.candidate.is_host_site_partner && (
                    <span className="ml-2 rounded bg-cyan-50 dark:bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-800 dark:text-cyan-300">
                      Host Partner
                    </span>
                  )}
                </td>
              ))}
            </tr>

            {/* Category A-E Breakdown Section Header */}
            <tr className="bg-surface-subtle">
              <td
                colSpan={compared.length + 1}
                className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-secondary"
              >
                Category A–E Rubric Breakdown (100 Points)
              </td>
            </tr>

            {RUBRIC_CATEGORY_ORDER.map((catCode: RubricCategoryCode) => {
              const meta = RUBRIC_CATEGORY_META[catCode];
              return (
                <tr key={catCode}>
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{meta.letter}.</span>{" "}
                    <span className="font-medium text-primary">{meta.label}</span>{" "}
                    <span className="font-mono text-[10px] text-faint">
                      ({meta.targetWeight}%)
                    </span>
                  </td>
                  {compared.map((b) => {
                    const catScores = b.scores.scores.filter((s) => s.category_code === catCode);
                    const earned = catScores.reduce(
                      (acc, s) => acc + (toNum(s.weighted_points) ?? 0),
                      0
                    );
                    const pct = meta.targetWeight > 0 ? (earned / meta.targetWeight) * 100 : 0;
                    return (
                      <td key={b.candidate.id} className="border-l border-edge px-4 py-2.5">
                        <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                          <span className="font-semibold text-primary">
                            {catScores.length > 0 ? earned.toFixed(2) : "—"}
                          </span>
                          <span className="text-[10px] text-faint">
                            / {meta.targetWeight} pts
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full bg-emerald-500/80"
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Expandable 14-Criterion Granular Matrix */}
      {rubric && (
        <div className="rounded-lg border border-edge bg-surface">
          <button
            type="button"
            onClick={() => setShowCriteriaMatrix((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-primary hover:bg-surface-hover"
          >
            <span>Detailed 14-Criterion Score Matrix ({rubric.version_label})</span>
            {showCriteriaMatrix ? (
              <ChevronUp className="h-4 w-4 text-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted" />
            )}
          </button>

          {showCriteriaMatrix && (
            <div className="overflow-x-auto border-t border-edge">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-edge bg-surface-subtle text-[11px] text-muted">
                    <th className="px-4 py-2">Criterion (Weight)</th>
                    {compared.map((b) => (
                      <th key={b.candidate.id} className="border-l border-edge px-4 py-2 font-mono">
                        {b.candidate.candidate_code}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge-subtle">
                  {rubric.criteria.map((crit) => (
                    <tr key={crit.id}>
                      <td className="px-4 py-2 text-secondary">
                        {crit.display_name}{" "}
                        <span className="font-mono text-[10px] text-faint">
                          ({toNum(crit.weight_points)}%)
                        </span>
                      </td>
                      {compared.map((b) => {
                        const sc = b.scores.scores.find((s) => s.criterion_id === crit.id);
                        return (
                          <td
                            key={b.candidate.id}
                            className="border-l border-edge px-4 py-2 font-mono tabular-nums"
                          >
                            {sc ? (
                              <span className="text-primary">
                                <strong>{sc.score_1_to_5}/5</strong>{" "}
                                <span className="text-muted">
                                  ({toNum(sc.weighted_points)?.toFixed(2)} pts)
                                </span>
                              </span>
                            ) : (
                              <span className="text-faint">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {memo && (
        <ExecutiveMemoModal
          memo={memo}
          regenerating={memoLoading}
          onRegenerate={() => void handleGenerateMemo()}
          onClose={() => setMemo(null)}
        />
      )}
    </div>
  );
}
