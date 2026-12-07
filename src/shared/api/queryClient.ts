import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { useToastStore } from '@/shared/stores/useToastStore';
import {
  AniListApiError,
  NetworkError,
  RateLimitError,
  UnauthorizedError,
} from './errors';

function notifyRateLimit(error: unknown): void {
  if (error instanceof RateLimitError) {
    useToastStore.getState().addToast({
      variant: 'warning',
      message: `Too many requests. Please wait ${error.retryAfterSeconds}s.`,
      durationMs: 5000,
    });
  }
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError(error) {
        notifyRateLimit(error);
        if (error instanceof NetworkError) {
          useToastStore.getState().setIsOffline(true);
        }
      },
    }),
    mutationCache: new MutationCache({
      onError(error) {
        if (error instanceof RateLimitError) {
          notifyRateLimit(error);
          return;
        }
        if (error instanceof UnauthorizedError) {
          useToastStore.getState().addToast({
            variant: 'error',
            message: 'Session expired. Log in again to save your changes.',
            durationMs: 5000,
          });
          return;
        }
        if (error instanceof NetworkError) {
          useToastStore.getState().setIsOffline(true);
          useToastStore.getState().addToast({
            variant: 'error',
            message: error.message,
          });
          return;
        }
        if (error instanceof AniListApiError) {
          useToastStore.getState().addToast({
            variant: 'error',
            message: error.message,
          });
          return;
        }
        useToastStore.getState().addToast({
          variant: 'error',
          message: 'Something went wrong while saving changes.',
        });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 10 * 60 * 1000,
        gcTime: 60 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry(failureCount, error) {
          if (
            error instanceof RateLimitError ||
            error instanceof UnauthorizedError ||
            error instanceof AniListApiError
          ) {
            return false;
          }
          return failureCount < 1;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

const CACHE_STORAGE_KEY = 'aiznima:rq-cache:v1';
const MAX_PERSIST_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_PERSIST_ENTRIES = 60;
const MAX_PERSIST_BYTES = 1_500_000; // ~1.5 MB safety cap

interface PersistedQueryEntry {
  queryKey: readonly unknown[];
  data: unknown;
  dataUpdatedAt: number;
}

interface PersistedCachePayload {
  version: 1;
  entries: PersistedQueryEntry[];
}

function hydrateQueryCache(client: QueryClient): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as PersistedCachePayload;
    if (parsed?.version !== 1 || !Array.isArray(parsed.entries)) {
      return;
    }
    const cutoff = Date.now() - MAX_PERSIST_AGE_MS;
    for (const entry of parsed.entries) {
      if (
        !entry ||
        !Array.isArray(entry.queryKey) ||
        entry.data === undefined ||
        typeof entry.dataUpdatedAt !== 'number' ||
        entry.dataUpdatedAt < cutoff
      ) {
        continue;
      }
      client.setQueryData(entry.queryKey, entry.data, {
        updatedAt: entry.dataUpdatedAt,
      });
    }
  } catch {
    // Ignore corrupt or inaccessible storage
  }
}

function attachQueryCachePersistence(client: QueryClient): void {
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') {
    return;
  }
  hydrateQueryCache(client);

  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    persistTimer = null;
    try {
      const cutoff = Date.now() - MAX_PERSIST_AGE_MS;
      const entries = client
        .getQueryCache()
        .getAll()
        .filter(
          (query) =>
            query.state.status === 'success' &&
            query.state.data !== undefined &&
            query.state.dataUpdatedAt >= cutoff,
        )
        .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
        .slice(0, MAX_PERSIST_ENTRIES)
        .map<PersistedQueryEntry>((query) => ({
          queryKey: query.queryKey,
          data: query.state.data,
          dataUpdatedAt: query.state.dataUpdatedAt,
        }));

      let serialized = JSON.stringify({ version: 1, entries } satisfies PersistedCachePayload);
      while (serialized.length > MAX_PERSIST_BYTES && entries.length > 1) {
        entries.pop();
        serialized = JSON.stringify({ version: 1, entries } satisfies PersistedCachePayload);
      }

      if (serialized.length <= MAX_PERSIST_BYTES) {
        window.localStorage.setItem(CACHE_STORAGE_KEY, serialized);
      }
    } catch {
      // Ignore storage quota or serialization errors
    }
  };

  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') {
      return;
    }
    if (persistTimer) {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(flush, 1000);
  });
}

export const queryClient = createAppQueryClient();
attachQueryCachePersistence(queryClient);
