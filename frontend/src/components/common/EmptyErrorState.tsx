import { AlertTriangle, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorBanner({
  message,
  details,
  onRetry,
}: {
  message: string;
  details?: string[];
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium text-rose-900 dark:text-rose-100">{message}</p>
            {details && details.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-rose-800/90 dark:text-rose-200/90">
                {details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-400/40 dark:bg-rose-900/50 dark:text-rose-100 dark:hover:bg-rose-900"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function LoadingBlock({ rows = 4, label = "Loading..." }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 animate-pulse rounded-lg border border-edge bg-surface-subtle/80"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center rounded-lg border border-dashed border-edge-strong bg-surface/60 px-6 py-12 text-center"
    >
      {icon && <div className="mb-3 text-faint">{icon}</div>}
      <h3 className="text-sm font-semibold text-primary">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
