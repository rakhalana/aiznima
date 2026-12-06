const PENDING_DRAFT_PREFIX = 'aiznima:pending_draft:';
const DRAFT_TTL_MS = 15 * 60 * 1000;

interface StoredDraftEnvelope<T> {
  savedAt: number;
  data: T;
}

export function savePendingDraft<T>(key: string, data: T): void {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    const payload: StoredDraftEnvelope<T> = {
      savedAt: Date.now(),
      data,
    };
    window.sessionStorage.setItem(`${PENDING_DRAFT_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function readPendingDraft<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(`${PENDING_DRAFT_PREFIX}${key}`);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredDraftEnvelope<T>>;
    if (
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > DRAFT_TTL_MS ||
      parsed.data === undefined
    ) {
      window.sessionStorage.removeItem(`${PENDING_DRAFT_PREFIX}${key}`);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function clearPendingDraft(key: string): void {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.removeItem(`${PENDING_DRAFT_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}
