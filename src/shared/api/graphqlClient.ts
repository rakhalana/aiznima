import { env } from '@/shared/config/env';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { useToastStore } from '@/shared/stores/useToastStore';
import { logger } from '@/shared/utils/logger';
import {
  AniListApiError,
  NetworkError,
  RateLimitError,
  UnauthorizedError,
  type GraphQLErrorItem,
} from './errors';

export {
  AniListApiError,
  NetworkError,
  RateLimitError,
  UnauthorizedError,
  type GraphQLErrorItem,
};

export interface RequestOptions {
  signal?: AbortSignal;
  skipAuth?: boolean;
}

const MAX_CONCURRENT_REQUESTS = 3;
const LOW_REMAINING_THRESHOLD = 5;
const MIN_PACING_DELAY_MS = 250;
const MAX_PACING_DELAY_MS = 1500;

interface QueueEntry {
  resolve: () => void;
  reject: (reason?: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

let activeRequests = 0;
const requestQueue: QueueEntry[] = [];
const inFlightRequests = new Map<string, Promise<unknown>>();
let rateLimitRemaining: number | null = null;
let rateLimitResetAt = 0;
let nextAllowedDispatchAt = 0;

export function resetGraphqlClientState(): void {
  activeRequests = 0;
  requestQueue.length = 0;
  inFlightRequests.clear();
  rateLimitRemaining = null;
  rateLimitResetAt = 0;
  nextAllowedDispatchAt = 0;
}

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function checkRateLimitCooldown(): void {
  const rateLimitUntil = useToastStore.getState().rateLimitUntil;
  if (rateLimitUntil && rateLimitUntil > Date.now()) {
    const retryAfter = Math.max(1, Math.ceil((rateLimitUntil - Date.now()) / 1000));
    throw new RateLimitError(retryAfter);
  }
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function acquireSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const entry: QueueEntry = { resolve, reject, signal };
    if (signal) {
      const onAbort = () => {
        const index = requestQueue.indexOf(entry);
        if (index !== -1) {
          requestQueue.splice(index, 1);
        }
        reject(createAbortError());
      };
      entry.onAbort = onAbort;
      signal.addEventListener('abort', onAbort, { once: true });
    }
    requestQueue.push(entry);
  });
}

function releaseSlot(): void {
  activeRequests = Math.max(0, activeRequests - 1);
  while (activeRequests < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    const next = requestQueue.shift();
    if (!next) {
      break;
    }
    if (next.signal && next.onAbort) {
      next.signal.removeEventListener('abort', next.onAbort);
    }
    if (next.signal?.aborted) {
      next.reject(createAbortError());
      continue;
    }
    activeRequests += 1;
    next.resolve();
    break;
  }
}

function updateRateLimitBudget(headers: Headers): void {
  const remainingHeader = headers.get('X-RateLimit-Remaining');
  const resetHeader = headers.get('X-RateLimit-Reset');

  if (remainingHeader !== null) {
    const parsedRemaining = Number.parseInt(remainingHeader, 10);
    if (!Number.isNaN(parsedRemaining) && parsedRemaining >= 0) {
      rateLimitRemaining = parsedRemaining;
    }
  }

  if (resetHeader !== null) {
    const parsedReset = Number.parseInt(resetHeader, 10);
    if (!Number.isNaN(parsedReset) && parsedReset > 0) {
      // AniList sends Unix timestamp in seconds for X-RateLimit-Reset
      rateLimitResetAt = parsedReset > 1_000_000_000_000 ? parsedReset : parsedReset * 1000;
    }
  }

  const now = Date.now();
  if (rateLimitRemaining !== null && rateLimitRemaining <= LOW_REMAINING_THRESHOLD) {
    const remainingWindowMs = Math.max(1000, rateLimitResetAt - now);
    const spacingMs = Math.min(
      MAX_PACING_DELAY_MS,
      Math.max(
        MIN_PACING_DELAY_MS,
        Math.ceil(remainingWindowMs / Math.max(1, rateLimitRemaining + 1)),
      ),
    );
    nextAllowedDispatchAt = Math.max(nextAllowedDispatchAt, now + spacingMs);
  }
}

function buildDedupeKey(
  query: string,
  variables: unknown,
  hasValidToken: boolean,
): string | null {
  const trimmed = query.trimStart();
  if (/^mutation\b/i.test(trimmed)) {
    return null;
  }
  try {
    return `${hasValidToken ? 'auth' : 'guest'}:${trimmed}:${JSON.stringify(variables ?? null)}`;
  } catch {
    return null;
  }
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function parseRetryAfter(headerValue: string | null): number {
  if (!headerValue) {
    return 60;
  }
  const parsed = Number.parseInt(headerValue, 10);
  if (!Number.isNaN(parsed) && parsed > 0) {
    return parsed;
  }
  return 60;
}

export async function anilistRequest<
  TData,
  TVariables = Record<string, unknown>,
>(
  query: string,
  variables?: TVariables,
  options?: RequestOptions,
): Promise<TData> {
  checkRateLimitCooldown();

  const authState = useAuthStore.getState();
  const hasValidToken =
    !options?.skipAuth &&
    Boolean(authState.accessToken) &&
    (!authState.expiresAt || authState.expiresAt > Date.now());

  if (!options?.skipAuth && authState.accessToken && authState.expiresAt && authState.expiresAt <= Date.now()) {
    void authState.handleTokenExpired();
  }

  const dedupeKey = buildDedupeKey(query, variables, hasValidToken);
  if (dedupeKey) {
    const existing = inFlightRequests.get(dedupeKey) as Promise<TData> | undefined;
    if (existing) {
      return raceWithSignal(existing, options?.signal);
    }
  }

  const execute = async (): Promise<TData> => {
    await acquireSlot(options?.signal);
    try {
      checkRateLimitCooldown();

      const waitMs = nextAllowedDispatchAt - Date.now();
      if (waitMs > 0) {
        await sleepWithSignal(waitMs, options?.signal);
        checkRateLimitCooldown();
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };

      if (hasValidToken && authState.accessToken) {
        headers.Authorization = `Bearer ${authState.accessToken}`;
      }

      let response: Response;
      const startedAt = Date.now();

      try {
        response = await fetch(env.anilistApiUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ query, variables }),
          signal: options?.signal,
        });
      } catch (err) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'name' in err &&
          err.name === 'AbortError'
        ) {
          throw err;
        }
        logger.warn('Network failure calling AniList API', { err: String(err) });
        throw new NetworkError();
      }

      useToastStore.getState().setIsOffline(false);
      updateRateLimitBudget(response.headers);

      if (response.status === 429) {
        const retryAfter = parseRetryAfter(response.headers.get('Retry-After'));
        useToastStore.getState().setRateLimitUntil(Date.now() + retryAfter * 1000);
        logger.warn('AniList rate limit hit', { retryAfter });
        throw new RateLimitError(retryAfter);
      }

      if (response.status === 401) {
        if (useAuthStore.getState().accessToken) {
          await useAuthStore.getState().handleTokenExpired();
        }
        throw new UnauthorizedError();
      }

      let payload: { data?: TData; errors?: GraphQLErrorItem[] };
      try {
        payload = (await response.json()) as {
          data?: TData;
          errors?: GraphQLErrorItem[];
        };
      } catch {
        throw new AniListApiError(
          `Unexpected response from AniList (HTTP ${response.status}).`,
          response.status,
        );
      }

      if (payload.errors && payload.errors.length > 0) {
        const firstError = payload.errors[0];
        const message = firstError?.message || 'AniList returned an error.';
        const errorStatus = firstError?.status ?? response.status;

        if (
          errorStatus === 401 ||
          /invalid token/i.test(message) ||
          /unauthenticated/i.test(message)
        ) {
          if (useAuthStore.getState().accessToken) {
            await useAuthStore.getState().handleTokenExpired();
          }
          throw new UnauthorizedError(message);
        }

        logger.warn('AniList GraphQL error', { status: errorStatus, message });
        throw new AniListApiError(message, errorStatus, payload.errors);
      }

      if (!response.ok || payload.data === undefined) {
        throw new AniListApiError(
          `AniList request failed (HTTP ${response.status}).`,
          response.status,
        );
      }

      useToastStore.getState().setRateLimitUntil(null);
      logger.debug('AniList request succeeded', { durationMs: Date.now() - startedAt });
      return payload.data;
    } finally {
      releaseSlot();
    }
  };

  const requestPromise = execute();
  if (dedupeKey) {
    inFlightRequests.set(dedupeKey, requestPromise);
    requestPromise.finally(() => {
      if (inFlightRequests.get(dedupeKey) === requestPromise) {
        inFlightRequests.delete(dedupeKey);
      }
    }).catch(() => {});
  }

  return requestPromise;
}
