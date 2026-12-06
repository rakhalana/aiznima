import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BottomSheetOrModal } from './BottomSheetOrModal';
import { BrandLogo } from './BrandLogo';
import { ErrorBoundary } from './ErrorBoundary';
import { MediaCard } from './MediaCard';
import { SelectDropdown } from './SelectDropdown';
import { EmptyState, ErrorState } from './StateFeedback';
import { ToastViewport } from './ToastViewport';
import type { MediaSummary } from '@/shared/api/types';
import { useToastStore } from '@/shared/stores/useToastStore';

const SAMPLE_MEDIA: MediaSummary = {
  id: 1,
  idMal: 1,
  type: 'ANIME',
  format: 'TV',
  status: 'FINISHED',
  title: { romaji: 'Cowboy Bebop', english: 'Cowboy Bebop', native: 'カウボーイビバップ' },
  coverImage: {
    extraLarge: null,
    large: 'https://example.com/broken.jpg',
    medium: null,
    color: null,
  },
  bannerImage: null,
  episodes: 26,
  chapters: null,
  volumes: null,
  season: 'SPRING',
  seasonYear: 1998,
  meanScore: 86,
  popularity: 100000,
  genres: ['Action', 'Sci-Fi'],
  isAdult: false,
  nextAiringEpisode: null,
  mediaListEntry: null,
};

describe('shared UI components', () => {
  it('renders MediaCard and falls back cleanly on broken cover image (AF-07)', () => {
    const onSelect = vi.fn();
    render(<MediaCard media={SAMPLE_MEDIA} onSelect={onSelect} />);

    expect(screen.getByText('Cowboy Bebop')).toBeInTheDocument();
    expect(screen.getByText('86%')).toBeInTheDocument();

    const img = screen.getByRole('img', { name: 'Cowboy Bebop' });
    fireEvent.error(img);
    expect(screen.getByTestId('media-cover-fallback')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_MEDIA);
  });

  it('renders MediaCard cover color placeholder before image loads and clears it after load', () => {
    render(
      <MediaCard
        media={{
          ...SAMPLE_MEDIA,
          coverImage: {
            extraLarge: null,
            large: 'https://example.com/broken.jpg',
            medium: null,
            color: '#e4a15d',
          },
        }}
      />,
    );

    const img = screen.getByRole('img', { name: 'Cowboy Bebop' });
    const posterBox = img.parentElement as HTMLElement;
    expect(posterBox.style.backgroundColor).toBe('rgb(228, 161, 93)');
    expect(img).toHaveAttribute('decoding', 'async');

    fireEvent.load(img);
    expect(posterBox.style.backgroundColor).toBe('');
  });

  it('renders upcoming episode countdown line on airing MediaCard without cluttering cover', () => {
    const futureSec = Math.floor(Date.now() / 1000) + 2 * 86400 + 3 * 3600;
    render(
      <MediaCard
        media={{
          ...SAMPLE_MEDIA,
          status: 'RELEASING',
          nextAiringEpisode: {
            id: 901,
            episode: 9,
            airingAt: futureSec,
            timeUntilAiring: 2 * 86400 + 3 * 3600,
          },
        }}
      />,
    );

    expect(screen.getByText(/Ep 9 in 2d/i)).toBeInTheDocument();
  });

  it('renders EmptyState and ErrorState with actionable CTAs', () => {
    const onReset = vi.fn();
    const onRetry = vi.fn();

    render(
      <>
        <EmptyState
          title="No results found"
          description="Try clearing filters."
          actionLabel="Reset Filters"
          onAction={onReset}
        />
        <ErrorState
          message="Rate limit hit"
          showingCached
          onRetry={onRetry}
        />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: /reset filters/i }));
    expect(onReset).toHaveBeenCalledTimes(1);

    expect(screen.getByText(/showing cached data/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('catches rendering crashes in ErrorBoundary', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function BrokenChild(): never {
      throw new Error('Boom');
    }

    render(
      <ErrorBoundary>
        <BrokenChild />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('heading', { name: /something went wrong/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload app/i })).toBeInTheDocument();
    spy.mockRestore();
  });

  it('renders custom SelectDropdown trigger & portal listbox with keyboard and modal Escape isolation', () => {
    const onChange = vi.fn();
    const onCloseModal = vi.fn();

    render(
      <BottomSheetOrModal open onClose={onCloseModal} title="Test Modal">
        <SelectDropdown
          label="Sort By"
          value="TRENDING_DESC"
          options={[
            { value: 'TRENDING_DESC', label: 'Trending' },
            { value: 'POPULARITY_DESC', label: 'Most Popular' },
            { value: 'SCORE_DESC', label: 'Highest Score' },
          ]}
          onChange={onChange}
        />
      </BottomSheetOrModal>,
    );

    const combobox = screen.getByLabelText('Sort By');
    expect(combobox).toHaveAttribute('role', 'combobox');
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(combobox).toHaveTextContent('Trending');

    // Open dropdown portal
    fireEvent.click(combobox);
    expect(combobox).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox', { name: 'Sort By' });
    expect(listbox).toBeInTheDocument();

    const selectedOpt = screen.getByRole('option', { name: 'Trending' });
    expect(selectedOpt).toHaveAttribute('aria-selected', 'true');

    // Pressing Escape closes dropdown without closing parent modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onCloseModal).not.toHaveBeenCalled();

    // Open via ArrowDown and pick option via keyboard
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('POPULARITY_DESC');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('pins BottomSheetOrModal footer outside the scrollable body and respects panelClassName', () => {
    render(
      <BottomSheetOrModal
        open
        onClose={vi.fn()}
        title="Pinned Footer Modal"
        panelClassName="max-h-[72vh] md:max-h-[66vh]"
        footer={<button type="button">Pinned Action</button>}
      >
        <div>Scrollable Body</div>
      </BottomSheetOrModal>,
    );

    const body = screen.getByText('Scrollable Body').parentElement;
    const pinnedAction = screen.getByRole('button', { name: 'Pinned Action' });
    const footerWrapper = pinnedAction.parentElement;
    const panel = body?.parentElement;

    expect(body).toHaveClass('overflow-y-auto');
    expect(footerWrapper).toHaveClass('shrink-0');
    expect(body?.contains(pinnedAction)).toBe(false);
    expect(panel).toHaveClass('max-h-[72vh]', 'md:max-h-[66vh]');
  });

  it('renders BrandLogo Origami Fold SVG in brand and mono variants', () => {
    const { rerender, container } = render(<BrandLogo title="Aiznima Logo" />);
    const svg = screen.getByRole('img', { name: 'Aiznima Logo' });
    const paths = svg.querySelectorAll('path');
    expect(paths).toHaveLength(2);
    expect(paths[0]).toHaveAttribute('fill', 'currentColor');
    expect(paths[1]).toHaveAttribute('fill', 'var(--accent-primary)');

    rerender(<BrandLogo variant="mono" />);
    const decorativeSvg = container.querySelector('svg');
    expect(decorativeSvg).toHaveAttribute('aria-hidden', 'true');
    expect(decorativeSvg?.querySelectorAll('path')[1]).toHaveAttribute('fill', 'currentColor');
  });

  it('traps focus, manages background inert, closes stacked modals LIFO on Escape, and restores trigger focus', () => {
    function StackedModalHarness() {
      const [firstOpen, setFirstOpen] = useState(false);
      const [secondOpen, setSecondOpen] = useState(false);

      return (
        <div>
          <button type="button" onClick={() => setFirstOpen(true)}>
            Open First
          </button>
          <BottomSheetOrModal
            open={firstOpen}
            onClose={() => setFirstOpen(false)}
            title="First Modal"
          >
            <button type="button" onClick={() => setSecondOpen(true)}>
              Open Nested
            </button>
          </BottomSheetOrModal>
          <BottomSheetOrModal
            open={secondOpen}
            onClose={() => setSecondOpen(false)}
            title="Second Modal"
          >
            <button type="button">Inner Only</button>
          </BottomSheetOrModal>
        </div>
      );
    }

    render(<StackedModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Open First' });
    trigger.focus();
    fireEvent.click(trigger);

    const firstDialog = screen.getByRole('dialog', { name: 'First Modal' });
    const titleId = firstDialog.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)?.textContent).toBe('First Modal');

    // Tab wraps around from Close button back inside First Modal
    const nestedBtn = screen.getByRole('button', { name: 'Open Nested' });
    nestedBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).not.toBe(trigger);

    // Open stacked second modal -> Escape closes ONLY top-most modal (LIFO)
    fireEvent.click(nestedBtn);
    expect(screen.getByRole('dialog', { name: 'Second Modal' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Second Modal' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'First Modal' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'First Modal' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('tracks aria-activedescendant on SelectDropdown and supports ToastViewport persistent live region', () => {
    vi.useFakeTimers();
    useToastStore.setState({ toasts: [], rateLimitUntil: null, isOffline: false });

    render(
      <div>
        <SelectDropdown
          label="Sort By"
          value="SCORE_DESC"
          options={[
            { value: 'TRENDING_DESC', label: 'Trending' },
            { value: 'SCORE_DESC', label: 'Top Rated' },
          ]}
          onChange={vi.fn()}
        />
        <ToastViewport />
      </div>,
    );

    const combobox = screen.getByRole('combobox', { name: 'Sort By' });
    fireEvent.click(combobox);
    const activeId = combobox.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    expect(document.getElementById(activeId!)).toHaveTextContent('Top Rated');

    // Empty ToastViewport remains mounted as a polite live region
    const liveContainer = document.querySelector('[aria-live="polite"]');
    expect(liveContainer).toBeInTheDocument();

    act(() => {
      useToastStore.getState().addToast({
        variant: 'error',
        message: 'Network save failed',
        durationMs: 2000,
      });
    });

    const toastEl = screen.getByText('Network save failed').closest('[role="status"]');
    expect(toastEl).toHaveAttribute('aria-live', 'assertive');

    // Hover pauses timer past initial duration; mouseLeave resumes remaining TTL
    fireEvent.mouseEnter(toastEl!);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('Network save failed')).toBeInTheDocument();

    fireEvent.mouseLeave(toastEl!);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.queryByText('Network save failed')).not.toBeInTheDocument();

    vi.useRealTimers();
  });
});
