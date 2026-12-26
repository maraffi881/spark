import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Check,
  Copy,
  Download,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { formatCurrency, formatDateTime } from "../../lib/domain";
import type { ComparisonMemoResponse } from "../../types/api";

interface ExecutiveMemoModalProps {
  memo: ComparisonMemoResponse;
  regenerating: boolean;
  onRegenerate: () => void;
  onClose: () => void;
}

/** Safe inline Markdown formatter (bold, inline code, italic) with zero innerHTML. */
function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10.5px] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(line.trim());
}

/** Pure React Markdown renderer tuned for crisp 1-page printable executive memos. */
function MarkdownMemoBody({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Headings
    if (line.startsWith("# ")) {
      blocks.push(
        <h1
          key={key++}
          className="border-b-2 border-slate-900 pb-2 text-lg font-bold tracking-tight text-slate-950"
        >
          {renderInline(line.slice(2))}
        </h1>
      );
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      blocks.push(
        <h2
          key={key++}
          className="mt-3.5 border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-emerald-800"
        >
          {renderInline(line.slice(3))}
        </h2>
      );
      i++;
      continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={key++} className="mt-2.5 text-xs font-bold text-slate-900">
          {renderInline(line.slice(4))}
        </h3>
      );
      i++;
      continue;
    }

    // Markdown table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(line);
      const alignments = parseTableRow(lines[i + 1]).map((cell) => {
        if (cell.endsWith(":") && !cell.startsWith(":")) return "text-right";
        if (cell.startsWith(":") && cell.endsWith(":")) return "text-center";
        return "text-left";
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse border border-slate-300 text-[11px] leading-snug">
            <thead>
              <tr className="bg-slate-100">
                {headers.map((h, colIdx) => (
                  <th
                    key={colIdx}
                    className={`border border-slate-300 px-2 py-1.5 font-semibold text-slate-800 ${
                      alignments[colIdx] ?? "text-left"
                    }`}
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={rowIdx} className={rowIdx % 2 === 1 ? "bg-slate-50/70" : "bg-white"}>
                  {row.map((cell, colIdx) => (
                    <td
                      key={colIdx}
                      className={`border border-slate-300 px-2 py-1 align-top text-slate-700 ${
                        alignments[colIdx] ?? "text-left"
                      }`}
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="my-1.5 list-disc space-y-1 pl-5 text-[11.5px] leading-snug text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={key++}
          className="my-1.5 list-decimal space-y-1 pl-5 text-[11.5px] leading-snug text-slate-700"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line)) {
      blocks.push(<hr key={key++} className="my-2 border-slate-300" />);
      i++;
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={key++} className="my-1.5 text-[11.5px] leading-relaxed text-slate-700">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1">{blocks}</div>;
}

export function ExecutiveMemoModal({
  memo,
  regenerating,
  onRegenerate,
  onClose,
}: ExecutiveMemoModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.body.classList.add("memo-print-open");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("memo-print-open");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(memo.memo_markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
  };

  const handleDownload = () => {
    const blob = new Blob([memo.memo_markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${memo.ring_code}-executive-comparison-memo.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const winner = memo.candidates[0];
  const runnerUp = memo.candidates[1];
  const scoreDelta =
    winner?.effective_score != null && runnerUp?.effective_score != null
      ? winner.effective_score - runnerUp.effective_score
      : null;
  const costDeltaLocal =
    winner && runnerUp ? winner.cost_delta_3yr_local - runnerUp.cost_delta_3yr_local : null;
  const costDeltaUsd =
    winner && runnerUp ? winner.cost_delta_3yr_usd - runnerUp.cost_delta_3yr_usd : null;

  return (
    <div
      style={{ backgroundColor: "var(--modal-backdrop)" }}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Executive Comparison Memo for ${memo.ring_code}`}
    >
      <div
        style={{ boxShadow: "var(--modal-shadow)" }}
        className="w-full max-w-4xl overflow-hidden rounded-xl border border-edge-strong bg-white"
      >
        {/* Toolbar (hidden on print) */}
        <div className="memo-print-hide flex flex-wrap items-center justify-between gap-2 border-b border-edge bg-surface-subtle px-4 py-3 text-primary">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-sm font-semibold">1-Page Executive Memo</span>
            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 ring-1 ring-inset ring-edge dark:text-emerald-300">
              {memo.ring_code}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${
                memo.provider === "gemini"
                  ? "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/20 dark:text-violet-200 dark:ring-0"
                  : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-0"
              }`}
              title={memo.fallback_reason ?? `Generated by ${memo.model ?? memo.provider}`}
            >
              <Sparkles className="h-3 w-3" />
              {memo.provider === "gemini"
                ? `Gemini (${memo.model ?? "AI"})`
                : "Template Fallback"}
            </span>
            {memo.pii_masked && (
              <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/20 dark:text-sky-200 dark:ring-0">
                <ShieldCheck className="h-3 w-3" />
                PII Masked
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onRegenerate}
              disabled={regenerating}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-edge-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? "animate-spin" : ""}`} />
              Regenerate
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-edge-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "Copied" : "Copy MD"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-edge-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
            >
              <Download className="h-3.5 w-3.5" />
              .md
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close memo view"
              className="cursor-pointer rounded p-1.5 text-muted hover:bg-surface-hover hover:text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* White-Paper Printable Body */}
        <article className="memo-print-root bg-white px-6 py-6 text-slate-900 sm:px-8">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-widest text-slate-500">
            <div className="flex items-center gap-2.5">
              <img
                src="/branding/voltbay-logo-primary.png"
                alt="VoltBay"
                className="h-6 w-auto object-contain"
              />
              <span className="font-bold text-emerald-700">
                VoltBay Site Planner · Investment Committee Memo
              </span>
            </div>
            <span className="font-mono">
              {formatDateTime(memo.generated_at)} · Rubric {memo.rubric_version ?? "Active"}
            </span>
          </header>

          {/* Deterministic Head-to-Head Summary Strip */}
          {winner && runnerUp && (
            <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Primary Rec.
                </p>
                <p className="mt-0.5 font-mono text-xs font-bold text-emerald-800">
                  {winner.candidate_code}
                </p>
                <p className="truncate text-[10.5px] text-slate-600">{winner.name}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Backup / Leverage
                </p>
                <p className="mt-0.5 font-mono text-xs font-bold text-slate-800">
                  {runnerUp.candidate_code}
                </p>
                <p className="truncate text-[10.5px] text-slate-600">{runnerUp.name}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Score Delta
                </p>
                <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {scoreDelta !== null
                    ? `${scoreDelta >= 0 ? "+" : ""}${scoreDelta.toFixed(2)} pts`
                    : "Pending"}
                </p>
                <p className="text-[10.5px] text-slate-500">
                  {winner.effective_score?.toFixed(1) ?? "—"} vs{" "}
                  {runnerUp.effective_score?.toFixed(1) ?? "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  3-Yr Cost Delta (A − B)
                </p>
                <p
                  className={`mt-0.5 font-mono text-xs font-bold tabular-nums ${
                    (costDeltaLocal ?? 0) <= 0 ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {costDeltaLocal !== null
                    ? `${costDeltaLocal > 0 ? "+" : ""}${formatCurrency(
                        costDeltaLocal,
                        winner.currency_code,
                        true
                      )}`
                    : "—"}
                </p>
                <p className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                  {costDeltaUsd !== null
                    ? `${costDeltaUsd > 0 ? "+" : ""}${formatCurrency(costDeltaUsd, "USD")}`
                    : "—"}
                </p>
              </div>
            </div>
          )}

          {/* Rendered Markdown Body */}
          <MarkdownMemoBody markdown={memo.memo_markdown} />

          {/* Footer */}
          <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[9.5px] text-slate-400">
            <span>
              Internal decision document — figures derived deterministically from VoltBay PostGIS database.
            </span>
            <span className="font-mono">
              Source: {memo.provider === "gemini" ? memo.model ?? "Gemini API" : "Deterministic Template"}
            </span>
          </footer>
        </article>
      </div>
    </div>
  );
}
