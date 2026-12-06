import { create } from 'zustand';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
  action?: ToastAction;
  durationMs: number;
}

interface TimerRecord {
  timerId: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  remainingMs: number;
}

const toastTimers = new Map<string, TimerRecord>();

function clearToastTimer(id: string): void {
  const rec = toastTimers.get(id);
  if (rec?.timerId) {
    clearTimeout(rec.timerId);
  }
  toastTimers.delete(id);
}

interface ToastState {
  toasts: ToastItem[];
  rateLimitUntil: number | null;
  isOffline: boolean;
  addToast: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => string;
  dismissToast: (id: string) => void;
  pauseToastTimer: (id: string) => void;
  resumeToastTimer: (id: string) => void;
  setRateLimitUntil: (timestamp: number | null) => void;
  setIsOffline: (offline: boolean) => void;
}

export const useToastStore = create<ToastState>((set, get) => {
  const scheduleDismiss = (id: string, delayMs: number) => {
    const existing = toastTimers.get(id);
    if (existing?.timerId) {
      clearTimeout(existing.timerId);
    }
    const timerId = setTimeout(() => {
      toastTimers.delete(id);
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, delayMs);

    toastTimers.set(id, {
      timerId,
      startedAt: Date.now(),
      remainingMs: delayMs,
    });
  };

  return {
    toasts: [],
    rateLimitUntil: null,
    isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,

    addToast({ variant, message, action, durationMs }) {
      const effectiveDuration = durationMs ?? (action ? 8000 : 4500);
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      set((state) => {
        const nextToasts = [...state.toasts.slice(-2), { id, variant, message, action, durationMs: effectiveDuration }];
        const keptIds = new Set(nextToasts.map((t) => t.id));
        for (const oldToast of state.toasts) {
          if (!keptIds.has(oldToast.id)) {
            clearToastTimer(oldToast.id);
          }
        }
        return { toasts: nextToasts };
      });

      if (effectiveDuration > 0) {
        scheduleDismiss(id, effectiveDuration);
      }

      return id;
    },

    dismissToast(id) {
      clearToastTimer(id);
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    },

    pauseToastTimer(id) {
      const rec = toastTimers.get(id);
      if (!rec || rec.timerId === null) {
        return;
      }
      clearTimeout(rec.timerId);
      const elapsed = Date.now() - rec.startedAt;
      const remainingMs = Math.max(0, rec.remainingMs - elapsed);
      toastTimers.set(id, { timerId: null, startedAt: 0, remainingMs });
    },

    resumeToastTimer(id) {
      const rec = toastTimers.get(id);
      if (!rec || rec.timerId !== null) {
        return;
      }
      const stillVisible = get().toasts.some((t) => t.id === id);
      if (!stillVisible) {
        toastTimers.delete(id);
        return;
      }
      scheduleDismiss(id, Math.max(1000, rec.remainingMs));
    },

    setRateLimitUntil(rateLimitUntil) {
      set({ rateLimitUntil });
    },

    setIsOffline(isOffline) {
      set({ isOffline });
    },
  };
});
