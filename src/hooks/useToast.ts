import { create } from 'zustand';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStore {
  toasts: ToastItem[];
  pushToast: (
    message: string,
    options?: {
      tone?: ToastItem['tone'];
      durationMs?: number;
      actionLabel?: string;
      onAction?: () => void;
    }
  ) => string;
  dismissToast: (id: string) => void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  pushToast: (message, options) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const item: ToastItem = {
      id,
      message,
      tone: options?.tone ?? 'info',
      actionLabel: options?.actionLabel,
      onAction: options?.onAction,
    };
    set((s) => {
      const evicted = s.toasts.slice(0, Math.max(0, s.toasts.length - 2));
      for (const old of evicted) {
        const oldTimer = timers.get(old.id);
        if (oldTimer) {
          clearTimeout(oldTimer);
          timers.delete(old.id);
        }
      }
      return { toasts: [...s.toasts.slice(-2), item] };
    });
    const duration = options?.durationMs ?? (options?.actionLabel ? 5500 : 2800);
    const timer = setTimeout(() => {
      timers.delete(id);
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, duration);
    timers.set(id, timer);
    return id;
  },
  dismissToast: (id) => {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
