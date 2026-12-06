import { useMemo } from 'react';
import { ArrowLeft, Compass, Sparkles } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoginPromptStore } from '@/features/auth/stores/useLoginPromptStore';
import { usePersonalizedTaste } from '@/features/taste/hooks/usePersonalizedTaste';
import type { MediaSummary, MediaType } from '@/shared/api/types';
import { MediaCard } from '@/shared/components/MediaCard';
import { SegmentedTabs } from '@/shared/components/SegmentedTabs';
import { MediaCardSkeleton } from '@/shared/components/Skeleton';
import { EmptyState, ErrorState } from '@/shared/components/StateFeedback';
import { ViewModeToggle } from '@/shared/components/ViewModeToggle';
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle';
import { usePreferredTitleLanguage } from '@/shared/hooks/usePreferredTitleLanguage';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';

type RecommendationFilter = 'ALL' | 'HIDDEN_GEMS' | 'IN_PLANNING';

const FILTER_OPTIONS: Array<{ id: RecommendationFilter; label: string }> = [
  { id: 'ALL', label: 'All Matches' },
  { id: 'HIDDEN_GEMS', label: 'Hidden Gems' },
  { id: 'IN_PLANNING', label: 'In Planning' },
];

export function RecommendedPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const storeType = usePrefsStore((state) => state.activeMediaType);
  const setActiveMediaType = usePrefsStore((state) => state.setActiveMediaType);
  const viewMode = usePrefsStore((state) => state.recommendedViewMode);
  const setViewMode = usePrefsStore((state) => state.setRecommendedViewMode);
  const accessToken = useAuthStore((state) => state.accessToken);
  const openLoginPrompt = useLoginPromptStore((state) => state.openLoginPrompt);
  const preferredLanguage = usePreferredTitleLanguage();

  const rawType = searchParams.get('type');
  const mediaType: MediaType =
    rawType === 'MANGA' || rawType === 'ANIME' ? rawType : storeType;
  const rawFilter = searchParams.get('filter');
  const filter: RecommendationFilter =
    rawFilter === 'HIDDEN_GEMS' || rawFilter === 'IN_PLANNING' ? rawFilter : 'ALL';
  useDocumentTitle('Recommended For You');

  const {
    profile,
    recommendations,
    isLoadingStats,
    isLoadingRecommendations,
    isErrorStats,
    isErrorRecommendations,
    refetchAll,
  } = usePersonalizedTaste(mediaType, { includeRecommendations: true });

  const filteredItems = useMemo(() => {
    switch (filter) {
      case 'HIDDEN_GEMS':
        return recommendations.filter((item) => item.isHiddenGem);
      case 'IN_PLANNING':
        return recommendations.filter((item) => item.inPlanning);
      case 'ALL':
      default:
        return recommendations;
    }
  }, [recommendations, filter]);

  const setFilter = (nextFilter: RecommendationFilter) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('type', mediaType);
    if (nextFilter === 'ALL') {
      nextParams.delete('filter');
    } else {
      nextParams.set('filter', nextFilter);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleSelectType = (nextType: MediaType) => {
    setActiveMediaType(nextType);
    setSearchParams({ type: nextType }, { replace: true });
  };

  const handleSelectMedia = (media: MediaSummary) => {
    navigate(`/media/${media.id}`);
  };

  const isLoading = isLoadingStats || isLoadingRecommendations;

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] md:min-h-9"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Back to Discover
        </button>

        <div className="flex items-center gap-2">
          <SegmentedTabs
            ariaLabel="Recommended media type"
            size="sm"
            value={mediaType}
            options={[
              { value: 'ANIME', label: 'Anime' },
              { value: 'MANGA', label: 'Manga' },
            ]}
            onChange={handleSelectType}
          />

          <ViewModeToggle
            mode={viewMode}
            size="sm"
            onToggle={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
          />
        </div>
      </div>

      <header className="space-y-1.5">
        <div className="flex items-center gap-2">

          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] md:text-2xl">
            Recommended For You
          </h1>
        </div>
        {profile?.isReady ? (
          <p className="text-xs text-[var(--text-secondary)] md:text-sm">
            {[
              'Matched from your Taste DNA',
              profile.favoriteEra || profile.topSource
                ? [
                    profile.topGenres.slice(0, 3).join(', '),
                    profile.favoriteEra ? `Era ${profile.favoriteEra.label}` : null,
                    profile.topSource ? profile.topSource.label : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : null,
            ]
              .filter(Boolean)
              .join(': ')}
          </p>
        ) : null}
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              aria-pressed={active}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-crisp ${active
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {isLoading && recommendations.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <MediaCardSkeleton key={idx} />
          ))}
        </div>
      ) : (isErrorStats || isErrorRecommendations) && recommendations.length === 0 ? (
        <ErrorState
          message="Unable to calculate personalized recommendations right now."
          onRetry={() => void refetchAll()}
        />
      ) : !profile?.isReady ? (
        <EmptyState
          icon={<Compass className="h-6 w-6" strokeWidth={1.75} />}
          title="Not enough taste data yet"
          description={
            accessToken
              ? 'Track and rate at least 3 titles in your list to unlock personalized recommendations.'
              : 'Log in with AniList and track at least 3 titles to unlock personalized recommendations.'
          }
          actionLabel={accessToken ? 'Back to Discover' : 'Login with AniList'}
          onAction={
            accessToken
              ? () => navigate('/')
              : () =>
                  openLoginPrompt(
                    'Log in with AniList to generate recommendations from your personal list.',
                    location.pathname + location.search,
                  )
          }
          secondaryActionLabel={accessToken ? undefined : 'Back to Discover'}
          onSecondaryAction={accessToken ? undefined : () => navigate('/')}
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" strokeWidth={1.75} />}
          title="No matches for this filter"
          description="Try switching back to All Matches or explore another media type."
          actionLabel="Show All Matches"
          onAction={() => setFilter('ALL')}
        />
      ) : viewMode === 'list' ? (
        <section aria-labelledby="recommended-results-heading">
          <h2 id="recommended-results-heading" className="sr-only">
            Recommended titles
          </h2>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-3">
            {filteredItems.map((item) => (
              <MediaCard
                key={item.media.id}
                media={item.media}
                layout="list"
                preferredLanguage={preferredLanguage}
                subtitleHint={item.subtitleHint}
                statusLabelOverride={item.inPlanning ? 'In Planning' : null}
                onSelect={handleSelectMedia}
              />
            ))}
          </div>
        </section>
      ) : (
        <section aria-labelledby="recommended-results-heading">
          <h2 id="recommended-results-heading" className="sr-only">
            Recommended titles
          </h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 md:gap-4 lg:grid-cols-5">
            {filteredItems.map((item) => (
              <MediaCard
                key={item.media.id}
                media={item.media}
                preferredLanguage={preferredLanguage}
                subtitleHint={item.subtitleHint}
                statusLabelOverride={item.inPlanning ? 'In Planning' : null}
                onSelect={handleSelectMedia}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
