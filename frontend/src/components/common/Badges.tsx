import { CheckCircle2, Clock, ShieldAlert, Skull, XCircle } from "lucide-react";
import { RING_STATUS_LABELS, STAGE_LABELS } from "../../lib/domain";
import type {
  CandidateStage,
  DecisionTier,
  KnockoutStatus,
  SearchRingStatus,
} from "../../types/api";

export function DecisionTierPill({
  tier,
  size = "sm",
}: {
  tier: DecisionTier;
  size?: "xs" | "sm" | "md";
}) {
  const styles: Record<DecisionTier, string> = {
    GREEN: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    AMBER: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    RED: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    UNSCORED: "border-slate-600/60 bg-slate-800/80 text-slate-300",
  };
  const dots: Record<DecisionTier, string> = {
    GREEN: "bg-emerald-400",
    AMBER: "bg-amber-400",
    RED: "bg-rose-400",
    UNSCORED: "bg-slate-400",
  };
  const labels: Record<DecisionTier, string> = {
    GREEN: "Green",
    AMBER: "Amber",
    RED: "Red",
    UNSCORED: "Unscored",
  };
  const padding =
    size === "xs"
      ? "px-1.5 py-0.5 text-[10px]"
      : size === "md"
        ? "px-2.5 py-1 text-xs"
        : "px-2 py-0.5 text-[11px]";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-semibold uppercase tracking-wide ${styles[tier]} ${padding}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[tier]}`} aria-hidden="true" />
      {labels[tier]}
    </span>
  );
}

export function StageBadge({ stage }: { stage: CandidateStage }) {
  const isGraveyard = stage === "REJECTED_GRAVEYARD";
  const isAdvanced =
    stage === "SITE_LOCKED_4A" ||
    stage === "RTB_NTP_4B" ||
    stage === "GRADUATED_TO_INVENTORY";
  const isReserve = stage === "RESERVE_BACKUP";

  const cls = isGraveyard
    ? "border-rose-500/40 bg-rose-950/60 text-rose-300"
    : isAdvanced
      ? "border-emerald-500/40 bg-emerald-950/60 text-emerald-300"
      : isReserve
        ? "border-amber-500/40 bg-amber-950/50 text-amber-300"
        : "border-slate-700 bg-slate-800/90 text-slate-200";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${cls}`}
    >
      {isGraveyard && <Skull className="h-3 w-3" aria-hidden="true" />}
      {STAGE_LABELS[stage]}
    </span>
  );
}

export function KnockoutStatusBadge({ status }: { status: KnockoutStatus }) {
  if (status === "PASSED") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        KO Passed
      </span>
    );
  }
  if (status === "FAILED") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        KO Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
      <Clock className="h-3 w-3" aria-hidden="true" />
      KO Pending
    </span>
  );
}

export function RingStatusBadge({ status }: { status: SearchRingStatus }) {
  const styles: Record<SearchRingStatus, string> = {
    PROPOSED: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    APPROVED: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    SCOUTING: "border-sky-500/40 bg-sky-500/15 text-sky-300",
    SITE_LOCKED: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    FULFILLED: "border-teal-500/40 bg-teal-500/15 text-teal-300",
    ON_HOLD: "border-slate-600 bg-slate-800 text-slate-300",
    CANCELLED: "border-slate-700 bg-slate-900 text-slate-400",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${styles[status]}`}
    >
      {RING_STATUS_LABELS[status]}
    </span>
  );
}

export function CompletenessBar({
  pct,
  tier,
  compact = false,
}: {
  pct: number;
  tier: DecisionTier;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const barColor =
    tier === "GREEN"
      ? "bg-emerald-500"
      : tier === "AMBER"
        ? "bg-amber-400"
        : tier === "RED"
          ? "bg-rose-500"
          : "bg-slate-500";
  return (
    <div className={compact ? "w-24" : "w-full"}>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-200 ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function ViewerReadOnlyNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded border border-sky-500/35 bg-sky-500/10 text-sky-200 ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-3 py-1.5 text-xs"
      }`}
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
      <span>Read-Only Investor View — mutation controls hidden & landlord PII masked</span>
    </div>
  );
}
