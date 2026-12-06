import { afterEach, describe, expect, it, vi } from 'vitest';

const nativeMocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  browserOpen: vi.fn(async () => {}),
  appGetLaunchUrl: vi.fn(async () => ({ url: 'aiznima://auth/callback#access_token=abc&state=123' })),
  addListener: vi.fn(async (_eventName: string, _cb: (p: unknown) => void) => ({ remove: vi.fn() })),
  exitApp: vi.fn(async () => {}),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: nativeMocks.isNativePlatform,
  },
}));

vi.mock('@capacitor/browser', () => ({
  Browser: {
    open: nativeMocks.browserOpen,
    close: vi.fn(async () => {}),
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: nativeMocks.appGetLaunchUrl,
    addListener: nativeMocks.addListener,
    exitApp: nativeMocks.exitApp,
  },
}));

vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setStyle: vi.fn(async () => {}),
    setBackgroundColor: vi.fn(async () => {}),
  },
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}));

import { isSafeHttpUrl, openExternalUrl, openOAuthUrl } from './browser';
import { registerNativeLifecycle } from './nativeHooks';

describe('platform browser & nativeHooks security', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    nativeMocks.isNativePlatform.mockReturnValue(false);
  });

  it('validates external URL schemes and blocks non-http(s) links', async () => {
    const windowOpenSpy = vi.fn();
    vi.stubGlobal('open', windowOpenSpy);

    expect(isSafeHttpUrl('https://anilist.co/anime/1')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:5173')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>')).toBe(false);
    expect(isSafeHttpUrl('intent://scan/#Intent')).toBe(false);
    expect(isSafeHttpUrl('/relative/path')).toBe(false);

    await openExternalUrl('javascript:alert(1)');
    expect(windowOpenSpy).not.toHaveBeenCalled();
    expect(nativeMocks.browserOpen).not.toHaveBeenCalled();

    await openExternalUrl('https://anilist.co/anime/1');
    expect(windowOpenSpy).toHaveBeenCalledWith(
      'https://anilist.co/anime/1',
      '_blank',
      'noopener,noreferrer',
    );

    await expect(openOAuthUrl('javascript:alert(1)')).rejects.toThrow(/unsafe/i);
  });

  it('handles cold-start getLaunchUrl with deduplication and backButton priority', async () => {
    nativeMocks.isNativePlatform.mockReturnValue(true);

    const listeners: Record<string, (payload: unknown) => void> = {};
    nativeMocks.addListener.mockImplementation(async (eventName: string, cb: (p: unknown) => void) => {
      listeners[eventName] = cb;
      return { remove: vi.fn() };
    });

    const onDeepLink = vi.fn();
    const onBackButton = vi.fn(() => true);

    registerNativeLifecycle({ onDeepLink, onBackButton });

    // Wait for getLaunchUrl microtask
    await Promise.resolve();
    await Promise.resolve();

    expect(onDeepLink).toHaveBeenCalledTimes(1);
    expect(onDeepLink).toHaveBeenCalledWith(
      'aiznima://auth/callback#access_token=abc&state=123',
    );

    // Duplicate appUrlOpen for the same URL within 3s is ignored
    listeners.appUrlOpen?.({ url: 'aiznima://auth/callback#access_token=abc&state=123' });
    expect(onDeepLink).toHaveBeenCalledTimes(1);

    // Handled backButton skips exitApp and history.back
    listeners.backButton?.({ canGoBack: false });
    expect(onBackButton).toHaveBeenCalledTimes(1);
    expect(nativeMocks.exitApp).not.toHaveBeenCalled();
  });
});
