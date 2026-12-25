import React from 'react';
import { X } from 'lucide-react';
import { useToastStore } from '../hooks/useToast';

/**
 * Fixed-position floating toast container (zero layout shift).
 */
export const ToastContainer: React.FC = () => {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const toneClasses =
          toast.tone === 'error'
            ? 'border-[var(--status-danger-border)] bg-panel text-[var(--status-danger)]'
            : toast.tone === 'warning'
              ? 'border-[var(--status-warning-border)] bg-panel text-[var(--status-warning)]'
              : toast.tone === 'success'
                ? 'border-[var(--status-ok-border)] bg-panel text-[var(--status-ok)]'
                : 'border-hairline bg-panel text-ink-primary';

        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg ${toneClasses}`}
          >
            <span className="flex-1 text-ink-primary">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  dismissToast(toast.id);
                }}
                className="rounded bg-spruce px-2 py-1 text-[11px] font-semibold text-white hover:bg-spruce-hover"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-ink-muted hover:bg-well hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
