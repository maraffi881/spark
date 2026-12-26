import { useState, type ReactNode } from "react";

export interface ChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
  tooltipTitle?: string;
  tooltipLines?: string[];
  highlight?: boolean;
}

export function ChartCard({
  title,
  subtitle,
  rightSlot,
  children,
}: {
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="themed-card print-card rounded-xl p-4 flex flex-col">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-primary">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        {rightSlot}
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </section>
  );
}

/** Crisp responsive SVG vertical bar chart with theme-aware gridlines & tooltip */
export function VerticalBarChart({
  data,
  color = "var(--chart-emerald)",
  secondaryColor,
  yFormatter = (v) => String(Math.round(v)),
  height = 210,
  emptyLabel = "No data in selected period",
  maxLabels = 10,
  legend,
}: {
  data: ChartDatum[];
  color?: string;
  secondaryColor?: string;
  yFormatter?: (v: number) => string;
  height?: number;
  emptyLabel?: string;
  maxLabels?: number;
  legend?: { label: string; color: string }[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length || data.every((d) => d.value === 0 && (d.secondaryValue ?? 0) === 0)) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed border-edge text-xs text-faint"
        style={{ height }}
      >
        {emptyLabel}
      </div>
    );
  }

  const W = 640;
  const H = height;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const rawMax = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0))
  );
  // Clean human-friendly axis maximum so mid-tick is crisp (e.g. 0 / 1k / 2k)
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  const niceNorm =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const niceMax = niceNorm * magnitude;
  const ticks = [0, 0.5, 1];

  const step = plotW / data.length;
  const hasSecondary = Boolean(secondaryColor);
  const groupW = Math.min(36, step * 0.72);
  const barW = hasSecondary ? Math.max(2, (groupW - 2) / 2) : Math.max(3, groupW);
  const labelStride = Math.max(1, Math.ceil(data.length / maxLabels));

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="relative">
      {legend && (
        <div className="mb-2 flex items-center gap-4 text-[11px] text-muted">
          {legend.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm inline-block"
                style={{ backgroundColor: l.color }}
              />
              {l.label}
            </span>
          ))}
        </div>
      )}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto overflow-visible select-none"
        role="img"
        aria-label="Chart visualization"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines & y-axis labels */}
        {ticks.map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke={t === 0 ? "var(--chart-baseline)" : "var(--chart-grid)"}
                strokeDasharray={t === 0 ? undefined : "3 3"}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="text-[10px] tabular-nums"
                fill="var(--chart-axis)"
              >
                {yFormatter(niceMax * t)}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {data.map((d, i) => {
          const cx = padL + step * i + step / 2;
          const h1 = Math.max(0, (d.value / niceMax) * plotH);
          const y1 = padT + plotH - h1;
          const h2 = hasSecondary
            ? Math.max(0, ((d.secondaryValue ?? 0) / niceMax) * plotH)
            : 0;
          const y2 = padT + plotH - h2;
          const isHovered = hoverIdx === i;

          return (
            <g
              key={`${d.label}-${i}`}
              onMouseEnter={() => setHoverIdx(i)}
              onFocus={() => setHoverIdx(i)}
              className="cursor-pointer"
            >
              <rect
                x={padL + step * i}
                y={padT}
                width={step}
                height={plotH}
                fill={isHovered ? "var(--chart-hover)" : "transparent"}
                rx={3}
              />

              {hasSecondary ? (
                <>
                  <rect
                    x={cx - barW - 1}
                    y={y1}
                    width={barW}
                    height={h1}
                    fill={color}
                    opacity={isHovered ? 1 : 0.88}
                    rx={2}
                  />
                  <rect
                    x={cx + 1}
                    y={y2}
                    width={barW}
                    height={h2}
                    fill={secondaryColor}
                    opacity={isHovered ? 1 : 0.85}
                    rx={2}
                  />
                </>
              ) : (
                <rect
                  x={cx - barW / 2}
                  y={y1}
                  width={barW}
                  height={h1}
                  fill={d.highlight ? "var(--chart-amber)" : color}
                  opacity={hoverIdx === null || isHovered ? 0.92 : 0.42}
                  rx={2.5}
                />
              )}

              {(i === data.length - 1 ||
                (i % labelStride === 0 && data.length - 1 - i >= Math.ceil(labelStride * 0.7))) && (
                <text
                  x={cx}
                  y={H - 8}
                  textAnchor="middle"
                  className="text-[10px] tabular-nums"
                  fill="var(--chart-axis)"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Hover Tooltip */}
      {hovered && hoverIdx !== null && (
        <div
          className="no-print pointer-events-none absolute top-0 z-10 rounded-lg border border-edge-strong px-2.5 py-1.5 text-xs shadow-lg"
          style={{
            backgroundColor: "var(--tooltip-bg)",
            left: `${Math.min(82, Math.max(8, ((hoverIdx + 0.5) / data.length) * 100))}%`,
            transform: "translateX(-50%)",
          }}
        >
          <p className="font-semibold text-primary">{hovered.tooltipTitle ?? hovered.label}</p>
          {(hovered.tooltipLines ?? [yFormatter(hovered.value)]).map((line, idx) => (
            <p key={idx} className="text-secondary tabular-nums whitespace-nowrap">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Crisp horizontal breakdown bars */
export function HorizontalBarList({
  items,
  emptyLabel = "No records yet",
}: {
  items: {
    key: string;
    label: string;
    valueText: string;
    subText?: string;
    pct: number;
    color?: string;
  }[];
  emptyLabel?: string;
}) {
  if (!items.length) {
    return (
      <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-edge text-xs text-faint">
        {emptyLabel}
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.key}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-primary truncate">{item.label}</span>
            <span className="shrink-0 tabular-nums text-secondary font-medium">
              {item.valueText}
              {item.subText && (
                <span className="ml-1.5 font-normal text-faint">{item.subText}</span>
              )}
            </span>
          </div>
          <div
            className="mt-1.5 h-2 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: "var(--chart-track)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(item.pct > 0 ? 2 : 0, Math.min(100, item.pct))}%`,
                backgroundColor: item.color ?? "var(--chart-emerald)",
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
