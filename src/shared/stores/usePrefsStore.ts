import { create } from 'zustand';
import { platformStorage, syncStatusBar } from '@/platform';
import type { MediaType, UserTitleLanguage } from '@/shared/api/types';

const PREFS_STORAGE_KEY = 'aiznima:prefs';
const THEME_FAST_KEY = 'aiznima:theme';
const THEME_TRANSITION_MS = 320;

let themeTransitionTimer: ReturnType<typeof setTimeout> | null = null;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function clearThemeTransition(): void {
  if (themeTransitionTimer !== null) {
    clearTimeout(themeTransitionTimer);
    themeTransitionTimer = null;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('theme-transition');
  }
}

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'grid' | 'list';

const VALID_TITLE_LANGUAGES = new Set<UserTitleLanguage>([
  'ROMAJI',
  'ENGLISH',
  'NATIVE',
  'ROMAJI_STYLISED',
  'ENGLISH_STYLISED',
  'NATIVE_STYLISED',
]);

interface StoredPrefs {
  theme: ThemeMode;
  guestShowAdult: boolean;
  guestTitleLanguage?: UserTitleLanguage;
  activeMediaType: MediaType;
  searchViewMode?: ViewMode;
  listViewMode?: ViewMode;
  recommendedViewMode?: ViewMode;
}

export interface PrefsState {
  theme: ThemeMode;
  guestShowAdult: boolean;
  guestTitleLanguage: UserTitleLanguage;
  activeMediaType: MediaType;
  searchViewMode: ViewMode;
  listViewMode: ViewMode;
  recommendedViewMode: ViewMode;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
  setGuestShowAdult: (show: boolean) => Promise<void>;
  setGuestTitleLanguage: (lang: UserTitleLanguage) => Promise<void>;
  setActiveMediaType: (type: MediaType) => Promise<void>;
  setSearchViewMode: (mode: ViewMode) => Promise<void>;
  setListViewMode: (mode: ViewMode) => Promise<void>;
  setRecommendedViewMode: (mode: ViewMode) => Promise<void>;
}

function applyThemeToDom(theme: ThemeMode, animate = false): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  const isDark = theme === 'dark';
  const hasThemeChanged = root.classList.contains('dark') !== isDark;

  if (animate && hasThemeChanged && !prefersReducedMotion()) {
    if (themeTransitionTimer !== null) {
      clearTimeout(themeTransitionTimer);
    }
    root.classList.add('theme-transition');
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      void window.getComputedStyle(root).backgroundColor;
    }
    root.classList.toggle('dark', isDark);
    themeTransitionTimer = setTimeout(() => {
      root.classList.remove('theme-transition');
      themeTransitionTimer = null;
    }, THEME_TRANSITION_MS);
  } else {
    if (!animate) {
      clearThemeTransition();
    }
    root.classList.toggle('dark', isDark);
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0B1120' : '#F8FAFC');
  }

  try {
    window.localStorage.setItem(THEME_FAST_KEY, theme);
  } catch {
    // Ignore storage restrictions
  }

  void syncStatusBar(theme);
}

async function persistPrefs(
  state: Pick<
    PrefsState,
    | 'theme'
    | 'guestShowAdult'
    | 'guestTitleLanguage'
    | 'activeMediaType'
    | 'searchViewMode'
    | 'listViewMode'
    | 'recommendedViewMode'
  >,
) {
  const payload: StoredPrefs = {
    theme: state.theme,
    guestShowAdult: state.guestShowAdult,
    guestTitleLanguage: state.guestTitleLanguage,
    activeMediaType: state.activeMediaType,
    searchViewMode: state.searchViewMode,
    listViewMode: state.listViewMode,
    recommendedViewMode: state.recommendedViewMode,
  };
  await platformStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  theme: 'light',
  guestShowAdult: false,
  guestTitleLanguage: 'ROMAJI',
  activeMediaType: 'ANIME',
  searchViewMode: 'grid',
  listViewMode: 'grid',
  recommendedViewMode: 'grid',
  isHydrated: false,

  async hydrate() {
    const raw = await platformStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      applyThemeToDom('light');
      set({ isHydrated: true });
      return;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light';
      const guestShowAdult = Boolean(parsed.guestShowAdult);
      const guestTitleLanguage: UserTitleLanguage =
        parsed.guestTitleLanguage && VALID_TITLE_LANGUAGES.has(parsed.guestTitleLanguage)
          ? parsed.guestTitleLanguage
          : 'ROMAJI';
      const activeMediaType: MediaType = parsed.activeMediaType === 'MANGA' ? 'MANGA' : 'ANIME';
      const searchViewMode: ViewMode = parsed.searchViewMode === 'list' ? 'list' : 'grid';
      const listViewMode: ViewMode = parsed.listViewMode === 'list' ? 'list' : 'grid';
      const recommendedViewMode: ViewMode =
        parsed.recommendedViewMode === 'list' ? 'list' : 'grid';

      applyThemeToDom(theme);
      set({
        theme,
        guestShowAdult,
        guestTitleLanguage,
        activeMediaType,
        searchViewMode,
        listViewMode,
        recommendedViewMode,
        isHydrated: true,
      });
      return;
    } catch {
      applyThemeToDom('light');
      set({ isHydrated: true });
    }
  },

  async setTheme(theme) {
    applyThemeToDom(theme, true);
    set({ theme });
    await persistPrefs({ ...get(), theme });
  },

  async toggleTheme() {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    await get().setTheme(next);
  },

  async setGuestShowAdult(guestShowAdult) {
    set({ guestShowAdult });
    await persistPrefs({ ...get(), guestShowAdult });
  },

  async setGuestTitleLanguage(guestTitleLanguage) {
    set({ guestTitleLanguage });
    await persistPrefs({ ...get(), guestTitleLanguage });
  },

  async setActiveMediaType(activeMediaType) {
    set({ activeMediaType });
    await persistPrefs({ ...get(), activeMediaType });
  },

  async setSearchViewMode(searchViewMode) {
    set({ searchViewMode });
    await persistPrefs({ ...get(), searchViewMode });
  },

  async setListViewMode(listViewMode) {
    set({ listViewMode });
    await persistPrefs({ ...get(), listViewMode });
  },

  async setRecommendedViewMode(recommendedViewMode) {
    set({ recommendedViewMode });
    await persistPrefs({ ...get(), recommendedViewMode });
  },
}));
