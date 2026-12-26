import type { ReactNode } from "react";

type BadgeTone = "emerald" | "amber" | "sky" | "rose" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: "accent-emerald-soft",
  amber: "accent-amber-soft",
  sky: "accent-sky-soft",
  rose: "accent-rose-soft",
  slate: "bg-surface-subtle text-secondary border-edge",
};

export function Badge({
  tone = "slate",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
