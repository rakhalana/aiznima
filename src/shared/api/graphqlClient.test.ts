import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AniListApiError,
  NetworkError,
  RateLimitError,
  UnauthorizedError,
  anilistRequest,
  resetGraphqlClientState,
} from './graphqlClient';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { useToastStore } from '@/shared/stores/useToastStore';

describe('anilistRequest', () => {
  beforeEach(async () => {
    resetGraphqlClientState();
    await useAuthStore.getState().logout();
    useToastStore.setState({ rateLimitUntil: null, isOffline: false });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends guest request without Authorization header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { Page: { media: [] } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await anilistRequest<{ Page: { media: unknown[] } }>('query { Page { media { id } } }');
    expect(data.Page.media).toEqual([]);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('attaches Bearer token when session is active', async () => {
    await useAuthStore.getState().setSession('secret-token-123', 3600);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { Viewer: { id: 1 } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await anilistRequest('query { Viewer { id } }');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-token-123');
  });

  it('throws RateLimitError with Retry-After and records cooldown on HTTP 429', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errors: [{ message: 'Too Many Requests' }] }), {
        status: 429,
        headers: { 'Retry-After': '45' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistRequest('query { Viewer { id } }')).rejects.toMatchObject({
      name: 'RateLimitError',
      retryAfterSeconds: 45,
    });
    expect(useToastStore.getState().rateLimitUntil).not.toBeNull();
  });

  it('clears session and throws UnauthorizedError on HTTP 401', async () => {
    await useAuthStore.getState().setSession('expired-token', 3600);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errors: [{ message: 'Invalid token' }] }), {
        status: 401,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistRequest('query { Viewer { id } }')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().sessionExpiredFlag).toBe(true);
  });

  it('maps GraphQL errors payload to AniListApiError', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ errors: [{ message: 'Not Found.', status: 404 }] }),
        { status: 404 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistRequest('query { Media { id } }')).rejects.toMatchObject({
      name: 'AniListApiError',
      status: 404,
      message: 'Not Found.',
    });
    expect(RateLimitError).toBeDefined();
    expect(AniListApiError).toBeDefined();
  });

  it('wraps fetch rejections in NetworkError and rethrows AbortError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(anilistRequest('query { Media { id } }')).rejects.toBeInstanceOf(
      NetworkError,
    );

    const abortError = new DOMException('Aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));
    await expect(anilistRequest('query { Media { id } }')).rejects.toThrow('Aborted');
  });

  it('short-circuits requests without calling fetch while rate-limit cooldown is active', async () => {
    useToastStore.setState({ rateLimitUntil: Date.now() + 30_000 });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistRequest('query { Page { media { id } } }')).rejects.toBeInstanceOf(
      RateLimitError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deduplicates identical in-flight read queries into a single fetch', async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const p1 = anilistRequest<{ Media: { id: number } }>('query { Media(id: 1) { id } }');
    const p2 = anilistRequest<{ Media: { id: number } }>('query { Media(id: 1) { id } }');

    await Promise.resolve();

    resolveFetch(
      new Response(JSON.stringify({ data: { Media: { id: 1 } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ Media: { id: 1 } });
    expect(r2).toEqual({ Media: { id: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caps concurrent requests at 3 and queues overflow requests', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const resolvers: Array<() => void> = [];

    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          resolvers.push(() => {
            inFlight -= 1;
            resolve(
              new Response(JSON.stringify({ data: { ok: true } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              }),
            );
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const promises = [1, 2, 3, 4, 5].map((id) =>
      anilistRequest(`query { Media(id: ${id}) { id } }`),
    );

    await Promise.resolve();
    expect(maxInFlight).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    while (resolvers.length > 0) {
      resolvers.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    await Promise.all(promises);
    expect(maxInFlight).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
