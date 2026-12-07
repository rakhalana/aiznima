import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  Bookmark,
  Calendar,
  Compass,
  LogIn,
  LogOut,
  Moon,
  Search,
  Settings,
  Smartphone,
  Sun,
  TriangleAlert,
  User,
  WifiOff,
} from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useLoginPromptStore } from '@/features/auth/stores/useLoginPromptStore';
import { useLogoutConfirmStore } from '@/features/auth/stores/useLogoutConfirmStore';
import { useUnreadNotificationCount } from '@/features/notifications/api/notificationQueries';
import { isNativePlatform } from '@/platform';
import { BrandLogo } from '@/shared/components/BrandLogo';
import { Button } from '@/shared/components/Button';
import { env } from '@/shared/config/env';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';
import { useToastStore } from '@/shared/stores/useToastStore';

interface AppShellProps {
  children: ReactNode;
}

function ThemeToggleIcon({
  theme,
  sizeClass = 'h-4 w-4',
}: {
  theme: 'light' | 'dark';
  sizeClass?: string;
}) {
  const isDark = theme === 'dark';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center ${sizeClass}`}
    >
      <Sun
        className={`theme-switch-icon absolute inset-0 h-full w-full ${
          isDark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0'
        }`}
        strokeWidth={1.75}
      />
      <Moon
        className={`theme-switch-icon absolute inset-0 h-full w-full ${
          isDark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100'
        }`}
        strokeWidth={1.75}
      />
    </span>
  );
}

const NAV_ITEMS = [
  { to: '/', label: 'Discover', icon: Compass, end: true },
  { to: '/search', label: 'Search', icon: Search, end: false },
  { to: '/schedule', label: 'Schedule', icon: Calendar, end: false },
  { to: '/my-list', label: 'My List', icon: Bookmark, end: false },
  { to: '/profile', label: 'Profile', icon: User, end: false },
] as const;

const MOBILE_TAB_PATHS = new Set<string>(NAV_ITEMS.map((item) => item.to));

export function shouldShowMobileBottomNav(pathname: string): boolean {
  const normalized =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname;
  return MOBILE_TAB_PATHS.has(normalized);
}

export function AppShell({ children }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const unreadNotificationCount = useUnreadNotificationCount();

  const theme = usePrefsStore((state) => state.theme);
  const toggleTheme = usePrefsStore((state) => state.toggleTheme);

  const accessToken = useAuthStore((state) => state.accessToken);
  const viewer = useAuthStore((state) => state.viewer);
  const sessionExpiredFlag = useAuthStore((state) => state.sessionExpiredFlag);
  const clearSessionExpiredFlag = useAuthStore((state) => state.clearSessionExpiredFlag);

  const isOffline = useToastStore((state) => state.isOffline);
  const rateLimitUntil = useToastStore((state) => state.rateLimitUntil);
  const setRateLimitUntil = useToastStore((state) => state.setRateLimitUntil);

  const openLoginPrompt = useLoginPromptStore((state) => state.openLoginPrompt);
  const openLogoutConfirm = useLogoutConfirmStore((state) => state.openLogoutConfirm);

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!rateLimitUntil || rateLimitUntil <= Date.now()) {
      return undefined;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= rateLimitUntil) {
        setRateLimitUntil(null);
      }
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [rateLimitUntil, setRateLimitUntil]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      event.preventDefault();
      if (location.pathname !== '/search') {
        navigate('/search');
      }
      window.requestAnimationFrame(() => {
        const searchInput = document.querySelector<HTMLInputElement>(
          'input[type="search"][aria-label="Search AniList catalog"]',
        );
        searchInput?.focus();
      });
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [location.pathname, navigate]);

  const isLoggedIn = Boolean(accessToken);
  const showApkDownload =
    env.platform !== 'apk' && !isNativePlatform() && env.apkDownloadUrl.length > 0;
  const showMobileHeader =
    location.pathname === '/profile' || location.pathname.startsWith('/profile/');
  const showMobileBottomNav = shouldShowMobileBottomNav(location.pathname);
  const isRateLimited = Boolean(rateLimitUntil && rateLimitUntil > nowMs);
  const retryRemaining =
    isRateLimited && rateLimitUntil
      ? Math.max(1, Math.ceil((rateLimitUntil - nowMs) / 1000))
      : 0;

  return (
    <div className="relative min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[var(--accent-solid)] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-token-lg"
      >
        Skip to main content
      </a>

      <div
        aria-hidden="true"
        className="ambient-canvas-wash pointer-events-none absolute inset-x-0 top-0 z-0 h-80 md:h-[420px]"
      />

      {/* Desktop Floating Glass Top-Navbar */}
      <header className="pointer-events-none sticky top-0 z-40 hidden px-4 pt-3 md:block md:px-8">
        <div className="glass-floating-nav pointer-events-auto mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 rounded-2xl px-3.5 lg:gap-3 lg:px-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex shrink-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-crisp hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            <BrandLogo className="h-7 w-7 shrink-0 text-[var(--text-primary)]" />
            <span className="text-[15px] font-bold tracking-tight">Aiznima</span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-0.5 rounded-xl border border-[var(--border-hairline)]/70 bg-[var(--bg-subtle)]/65 p-1 dark:border-white/[0.06] dark:bg-white/[0.04]"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] lg:px-3 ${
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-token-xs dark:bg-white/12 dark:text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/55 hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`hidden h-3.5 w-3.5 shrink-0 lg:block ${
                          isActive ? 'text-[var(--accent-primary)]' : ''
                        }`}
                        strokeWidth={isActive ? 2 : 1.75}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1">
            {showApkDownload ? (
              <a
                href={env.apkDownloadUrl}
                download="aiznima-latest.apk"
                rel="noopener noreferrer"
                aria-label="Download Android App"
                title="Download Android App"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-crisp hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] dark:hover:bg-white/[0.08] lg:h-9 lg:w-9 xl:w-auto xl:gap-1.5 xl:border xl:border-[var(--border-hairline)]/80 xl:bg-[var(--bg-surface)]/70 xl:px-2.5 xl:text-xs xl:font-medium xl:hover:border-[var(--border-strong)] dark:xl:border-white/[0.08] dark:xl:bg-white/[0.05]"
              >
                <Smartphone className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden xl:inline">Get App</span>
              </a>
            ) : null}

            <NavLink
              to="/notifications"
              aria-label={
                unreadNotificationCount > 0
                  ? `Notifications (${unreadNotificationCount} unread)`
                  : 'Notifications'
              }
              title="Notifications"
              className={({ isActive }) =>
                `relative inline-flex h-8 w-8 items-center justify-center rounded-xl transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] lg:h-9 lg:w-9 ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Bell
                    className="h-4 w-4"
                    strokeWidth={isActive ? 2 : 1.75}
                    aria-hidden="true"
                  />
                  {unreadNotificationCount > 0 ? (
                    <span className="tabular-nums absolute right-1 top-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[var(--accent-solid)] px-1 text-[9px] font-bold leading-[16px] text-white shadow-token-xs">
                      {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>

            <NavLink
              to="/settings"
              aria-label="Settings"
              title="Settings"
              className={({ isActive }) =>
                `inline-flex h-8 w-8 items-center justify-center rounded-xl transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] lg:h-9 lg:w-9 ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08]'
                }`
              }
            >
              {({ isActive }) => (
                <Settings
                  className="h-4 w-4"
                  strokeWidth={isActive ? 2 : 1.75}
                  aria-hidden="true"
                />
              )}
            </NavLink>

            <button
              type="button"
              onClick={() => void toggleTheme()}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)] dark:hover:bg-white/[0.08] transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] lg:h-9 lg:w-9"
            >
              <ThemeToggleIcon theme={theme} sizeClass="h-4 w-4" />
            </button>

            <div
              aria-hidden="true"
              className="mx-1 h-5 w-px bg-[var(--border-hairline)]"
            />

            {isLoggedIn ? (
              <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)]/80 bg-[var(--bg-surface)]/70 p-0.5 pl-1 dark:border-white/[0.08] dark:bg-white/[0.05]">
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  aria-label={`Open profile for ${viewer?.name ?? 'AniList User'}`}
                  className="flex items-center gap-2 rounded-lg py-0.5 pr-1.5 text-left transition-crisp hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  {viewer?.avatar?.medium ? (
                    <img
                      src={viewer.avatar.medium}
                      alt={viewer.name}
                      className="h-7 w-7 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-ink)]">
                      {viewer?.name?.charAt(0).toUpperCase() ?? 'U'}
                    </span>
                  )}
                  <span className="hidden max-w-[96px] truncate text-xs font-semibold text-[var(--text-primary)] lg:inline">
                    {viewer?.name ?? 'AniList User'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={openLogoutConfirm}
                  aria-label="Log out"
                  title="Log out"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--error-text)] transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ) : (
              <Button
                variant="primary"
                size="sm"
                aria-label="Login with AniList"
                leftIcon={<LogIn className="h-3.5 w-3.5" strokeWidth={1.75} />}
                onClick={() =>
                  openLoginPrompt(
                    undefined,
                    location.pathname + location.search,
                  )
                }
              >
                <span className="hidden xl:inline">Login with AniList</span>
                <span className="xl:hidden">Login</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Wrapper */}
      <div
        className={`relative z-10 flex min-w-0 flex-1 flex-col ${
          showMobileHeader ? '' : 'pt-safe-header md:pt-0'
        }`}
      >

        {/* Mobile Top Bar (Profile only) */}
        {showMobileHeader ? (
          <header className="glass-chrome-docked sticky top-0 z-30 flex items-center justify-between border-b px-3.5 pb-2.5 pt-safe-header sm:px-4 md:hidden">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded-lg"
            >
              <BrandLogo className="h-6 w-6 shrink-0 text-[var(--text-primary)]" />
              <span className="text-base font-bold tracking-tight">Aiznima</span>
            </button>

            <div className="flex items-center gap-1">
              {!isLoggedIn ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    openLoginPrompt(
                      undefined,
                      location.pathname + location.search,
                    )
                  }
                >
                  Login
                </Button>
              ) : null}
              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-crisp"
              >
                <ThemeToggleIcon theme={theme} sizeClass="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/settings')}
                aria-label="Open settings"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Settings className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </header>
        ) : null}

        {/* Global Status Banners */}
        {isOffline || isRateLimited || sessionExpiredFlag ? (
          <div className="relative z-10 mx-auto w-full max-w-7xl px-3.5 pt-2.5 sm:px-4 md:px-8 md:pt-3">
            {isOffline ? (
              <div
                role="status"
                className="mb-2.5 flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-secondary)] shadow-token-xs"
              >
                <WifiOff className="h-4 w-4 shrink-0 text-[var(--status-paused-text)]" strokeWidth={1.75} />
                <span>You are currently offline. Cached data remains available.</span>
              </div>
            ) : null}

            {isRateLimited ? (
              <div
                role="status"
                className="mb-2.5 flex items-center gap-2 rounded-xl border border-amber-300/60 bg-[var(--status-paused-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-paused-text)]"
              >
                <TriangleAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="tabular-nums">
                  Rate limit reached. Showing cached data — please wait ~{retryRemaining}s.
                </span>
              </div>
            ) : null}

            {sessionExpiredFlag ? (
              <div
                role="alert"
                className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200/70 bg-[var(--error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--error-text)]"
              >
                <span>Your AniList session expired. Log in again to sync changes.</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      openLoginPrompt(undefined, location.pathname + location.search);
                    }}
                    className="rounded-md border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 py-1 font-semibold text-[var(--error-text)] hover:bg-[var(--bg-subtle)]"
                  >
                    Log in
                  </button>
                  <button
                    type="button"
                    onClick={clearSessionExpiredFlag}
                    className="rounded-md px-2 py-1 hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Main Page Area */}
        <main
          id="main-content"
          tabIndex={-1}
          className={`relative z-10 mx-auto w-full max-w-7xl flex-1 px-3.5 pt-2.5 focus:outline-none sm:px-4 md:px-8 md:pb-14 md:pt-6 ${
            showMobileBottomNav ? 'pb-24' : 'pb-10'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      {showMobileBottomNav ? (
        <nav
          aria-label="Mobile navigation"
          className="glass-chrome-docked fixed inset-x-0 bottom-0 z-30 border-t pb-safe-nav md:hidden"
        >
          <div className="grid grid-cols-5 px-1 pt-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium transition-crisp ${
                      isActive
                        ? 'text-[var(--accent-primary)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`inline-flex h-7 w-12 items-center justify-center rounded-full transition-crisp ${
                          isActive ? 'bg-[var(--accent-soft)]' : ''
                        }`}
                      >
                        <Icon
                          className="h-5 w-5"
                          strokeWidth={isActive ? 2 : 1.75}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
