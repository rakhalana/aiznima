import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { UserProfile } from '@/shared/api/types';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';
import { useIsAdultFilter } from './useIsAdultFilter';

function makeViewer(
  displayAdultContent: boolean,
  includeAdultContentInSearch: boolean,
): UserProfile {
  return {
    id: 1,
    name: 'AdultFilterTester',
    about: null,
    avatar: null,
    bannerImage: null,
    siteUrl: null,
    options: {
      titleLanguage: 'ROMAJI',
      displayAdultContent,
      includeAdultContentInSearch,
      profileColor: 'blue',
    },
    mediaListOptions: null,
    statistics: null,
    favourites: null,
  };
}

describe('useIsAdultFilter', () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: null,
      expiresAt: null,
      viewer: null,
      isHydrated: true,
      sessionExpiredFlag: false,
    });
    usePrefsStore.setState({
      guestShowAdult: false,
      isHydrated: true,
    });
  });

  it('respects guestShowAdult in Guest Mode and hides adult content while authenticated viewer loads', () => {
    const guestOff = renderHook(() => useIsAdultFilter());
    expect(guestOff.result.current).toEqual({ allowAdult: false, isAdultQueryArg: false });

    usePrefsStore.setState({ guestShowAdult: true });
    const guestOn = renderHook(() => useIsAdultFilter({ context: 'search' }));
    expect(guestOn.result.current).toEqual({ allowAdult: true, isAdultQueryArg: undefined });

    // Token exists before viewer profile options finish hydrating -> safe false
    useAuthStore.setState({ accessToken: 'tok-1', viewer: null });
    const hydrating = renderHook(() => useIsAdultFilter());
    expect(hydrating.result.current).toEqual({ allowAdult: false, isAdultQueryArg: false });
  });

  it('enforces includeAdultContentInSearch specifically in search context', () => {
    useAuthStore.setState({
      accessToken: 'tok-1',
      viewer: makeViewer(true, false),
    });

    const generalHook = renderHook(() => useIsAdultFilter());
    expect(generalHook.result.current).toEqual({ allowAdult: true, isAdultQueryArg: undefined });

    const searchHook = renderHook(() => useIsAdultFilter({ context: 'search' }));
    expect(searchHook.result.current).toEqual({ allowAdult: false, isAdultQueryArg: false });

    useAuthStore.setState({
      accessToken: 'tok-1',
      viewer: makeViewer(true, true),
    });
    const searchEnabled = renderHook(() => useIsAdultFilter({ context: 'search' }));
    expect(searchEnabled.result.current).toEqual({
      allowAdult: true,
      isAdultQueryArg: undefined,
    });
  });
});
