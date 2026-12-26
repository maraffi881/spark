import type { ReactNode } from "react";

type Accent = "emerald" | "sky" | "amber" | "rose" | "slate";

const ACCENT_BAR: Record<Accent, string> = {
  emerald: "bg-emerald-500",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  slate: "bg-slate-500",
};

export function StatCard({
  label,
  value,
  subtext,
  badge,
  icon,
  accent = "slate",
}: {
  label: string;
  value: string;
  subtext?: string;
  badge?: ReactNode;
  icon?: ReactNode;
  accent?: Accent;
}) {
  return (
    <div className="print-card relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4">
      <div className={`absolute left-0 top-0 h-full w-0.5 ${ACCENT_BAR[accent]} opacity-80`} />
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          {label}
        </p>
        {icon && <span className="text-slate-500 shrink-0">{icon}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
        <p className="print-text-dark text-xl sm:text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
          {value}
        </p>
        {badge}
      </div>
      {subtext && (
        <p className="mt-1 text-xs text-slate-400 tabular-nums leading-snug">{subtext}</p>
      )}
    </div>
  );
}
