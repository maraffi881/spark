import type { ReactNode } from "react";

type Accent = "emerald" | "sky" | "amber" | "rose" | "slate";

const ACCENT_BAR: Record<Accent, string> = {
  emerald: "var(--chart-emerald)",
  sky: "var(--chart-sky)",
  amber: "var(--chart-amber)",
  rose: "var(--chart-rose)",
  slate: "var(--chart-slate)",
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
    <div className="themed-card print-card relative overflow-hidden rounded-xl p-3.5 sm:p-4">
      <div
        className="absolute left-0 top-0 h-full w-[3px] opacity-85"
        style={{ backgroundColor: ACCENT_BAR[accent] }}
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
          {label}
        </p>
        {icon && <span className="text-faint shrink-0">{icon}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
        <p className="text-xl sm:text-2xl font-semibold tracking-tight text-primary tabular-nums">
          {value}
        </p>
        {badge}
      </div>
      {subtext && (
        <p className="mt-1 text-xs text-muted tabular-nums leading-snug">{subtext}</p>
      )}
    </div>
  );
}
