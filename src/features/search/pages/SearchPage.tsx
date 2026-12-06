import { useEffect, useMemo, useRef, useState } from 'react';
import { Search as SearchIcon, SlidersHorizontal, Sparkles, Users, X } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoginPromptStore } from '@/features/auth/stores/useLoginPromptStore';
import { useMyListQuery } from '@/features/my-list/api/myListQueries';
import {
  createDefaultSearchFilters,
  useSearchCharactersQuery,
  useSearchMediaQuery,
  useSearchStaffQuery,
  useSearchStudiosQuery,
  useSearchUsersQuery,
  useTasteMainCharactersQuery,
  useTasteStaffByIdsQuery,
  useTasteStudiosByIdsQuery,
  type SearchFilters,
} from '@/features/search/api/searchQueries';
import { CharacterCard } from '@/features/search/components/CharacterCard';
import { FilterSheet } from '@/features/search/components/FilterSheet';
import { StaffCard } from '@/features/search/components/StaffCard';
import { StudioCard } from '@/features/search/components/StudioCard';
import { UserCard } from '@/features/search/components/UserCard';
import { getSearchCardHint, normalizeSearchInput } from '@/features/search/utils/searchHelpers';
import {
  buildMainCharactersFromMedia,
  buildSearchTasteContext,
  rankCharactersByTaste,
  rankStaffByTaste,
  rankStudiosByTaste,
} from '@/features/search/utils/searchTasteEngine';
import { useViewerDeepStatsQuery } from '@/features/taste/api/tasteQueries';
import { buildTasteProfile, flattenCollectionEntries } from '@/features/taste/utils/tasteEngine';
import { NetworkError } from '@/shared/api/graphqlClient';
import type {
  MediaFormat,
  MediaSeason,
  MediaSort,
  MediaStatus,
  SearchCharacterSort,
  SearchEntityType,
  SearchStaffSort,
  SearchStudioSort,
  UserSort,
} from '@/shared/api/types';
import { Button } from '@/shared/components/Button';
import { MediaCard } from '@/shared/components/MediaCard';
import { SegmentedTabs } from '@/shared/components/SegmentedTabs';
import { MediaCardSkeleton, MediaRowSkeleton } from '@/shared/components/Skeleton';
import { EmptyState, ErrorState } from '@/shared/components/StateFeedback';
import { ViewModeToggle } from '@/shared/components/ViewModeToggle';
import { useDebounce } from '@/shared/hooks/useDebounce';
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle';
import { useIsAdultFilter } from '@/shared/hooks/useIsAdultFilter';
import { usePreferredTitleLanguage } from '@/shared/hooks/usePreferredTitleLanguage';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';
import { formatMediaFormat, formatMediaStatus } from '@/shared/utils/formatters';

const SEARCH_TABS: Array<{
  type: SearchEntityType;
  label: string;
  placeholder: string;
}> = [
    { type: 'ANIME', label: 'Anime', placeholder: 'Search anime titles... ' },
    { type: 'MANGA', label: 'Manga', placeholder: 'Search manga titles... ' },
    { type: 'CHARACTER', label: 'Character', placeholder: 'Search characters... ' },
    { type: 'STAFF', label: 'Staff', placeholder: 'Search staff & voice actors... ' },
    { type: 'STUDIO', label: 'Studios', placeholder: 'Search animation studios... ' },
    { type: 'USER', label: 'Users', placeholder: 'Search AniList usernames... ' },
  ];

const VALID_ENTITY_TYPES = new Set<SearchEntityType>([
  'ANIME',
  'MANGA',
  'CHARACTER',
  'STAFF',
  'STUDIO',
  'USER',
]);

function parseEntityType(raw: string | null): SearchEntityType {
  const normalized = raw?.toUpperCase();
  if (normalized === 'STUDIOS') return 'STUDIO';
  if (normalized === 'USERS') return 'USER';
  if (normalized === 'CHARACTERS') return 'CHARACTER';
  if (normalized && VALID_ENTITY_TYPES.has(normalized as SearchEntityType)) {
    return normalized as SearchEntityType;
  }
  return 'ANIME';
}

function parseFiltersFromParams(params: URLSearchParams): SearchFilters {
  const type = parseEntityType(params.get('type'));
  const base = createDefaultSearchFilters(type, params.get('q') ?? '');
  const rawSort = params.get('sort');

  if (type === 'ANIME' || type === 'MANGA') {
    const rawYear = Number.parseInt(params.get('year') ?? '', 10);
    const rawGenres = params.get('genre');
    const rawTags = params.get('tag');
    const rawTagCategories = params.get('tagCategory');
    return {
      ...base,
      format: (params.get('format') as MediaFormat) || undefined,
      status: (params.get('status') as MediaStatus) || undefined,
      season: type === 'ANIME' ? (params.get('season') as MediaSeason) || undefined : undefined,
      year: !Number.isNaN(rawYear) && rawYear > 0 ? rawYear : undefined,
      genres: rawGenres ? rawGenres.split(',').filter(Boolean) : [],
      tags: rawTags ? rawTags.split(',').filter(Boolean) : [],
      tagCategories: rawTagCategories ? rawTagCategories.split(',').filter(Boolean) : [],
      sort: (rawSort as MediaSort) || 'TRENDING_DESC',
    };
  }

  if (type === 'CHARACTER') {
    return {
      ...base,
      characterSort: (rawSort as SearchCharacterSort) || 'FAVOURITES_DESC',
      isBirthday: params.get('birthday') === '1' ? true : undefined,
    };
  }

  if (type === 'STAFF') {
    return {
      ...base,
      staffSort: (rawSort as SearchStaffSort) || 'FAVOURITES_DESC',
      isBirthday: params.get('birthday') === '1' ? true : undefined,
    };
  }

  if (type === 'STUDIO') {
    return {
      ...base,
      studioSort: (rawSort as SearchStudioSort) || 'FAVOURITES_DESC',
      animationStudioOnly: params.get('animOnly') === '1' ? true : undefined,
    };
  }

  return {
    ...base,
    userSort: (rawSort as UserSort) || 'SEARCH_MATCH',
    isModerator: params.get('mod') === '1' ? true : undefined,
  };
}

function serializeFilters(filters: SearchFilters): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.search.trim()) next.set('q', filters.search.trim());
  if (filters.type !== 'ANIME') next.set('type', filters.type);

  if (filters.type === 'ANIME' || filters.type === 'MANGA') {
    if (filters.format) next.set('format', filters.format);
    if (filters.status) next.set('status', filters.status);
    if (filters.season && filters.type === 'ANIME') next.set('season', filters.season);
    if (filters.year) next.set('year', String(filters.year));
    if (filters.genres.length > 0) next.set('genre', filters.genres.join(','));
    if (filters.tags.length > 0) next.set('tag', filters.tags.join(','));
    if (filters.tagCategories.length > 0) {
      next.set('tagCategory', filters.tagCategories.join(','));
    }
    if (filters.sort !== 'TRENDING_DESC') next.set('sort', filters.sort);
  } else if (filters.type === 'CHARACTER') {
    if (filters.characterSort !== 'FAVOURITES_DESC') next.set('sort', filters.characterSort);
    if (filters.isBirthday) next.set('birthday', '1');
  } else if (filters.type === 'STAFF') {
    if (filters.staffSort !== 'FAVOURITES_DESC') next.set('sort', filters.staffSort);
    if (filters.isBirthday) next.set('birthday', '1');
  } else if (filters.type === 'STUDIO') {
    if (filters.studioSort !== 'FAVOURITES_DESC') next.set('sort', filters.studioSort);
    if (filters.animationStudioOnly) next.set('animOnly', '1');
  } else if (filters.type === 'USER') {
    if (filters.userSort !== 'SEARCH_MATCH') next.set('sort', filters.userSort);
    if (filters.isModerator) next.set('mod', '1');
  }

  return next;
}

function countActiveFilters(filters: SearchFilters): number {
  if (filters.type === 'ANIME' || filters.type === 'MANGA') {
    return (
      (filters.format ? 1 : 0) +
      (filters.status ? 1 : 0) +
      (filters.season && filters.type === 'ANIME' ? 1 : 0) +
      (filters.year ? 1 : 0) +
      filters.genres.length +
      filters.tags.length +
      filters.tagCategories.length +
      (filters.sort !== 'TRENDING_DESC' ? 1 : 0)
    );
  }
  if (filters.type === 'CHARACTER') {
    return (filters.isBirthday ? 1 : 0) + (filters.characterSort !== 'FAVOURITES_DESC' ? 1 : 0);
  }
  if (filters.type === 'STAFF') {
    return (filters.isBirthday ? 1 : 0) + (filters.staffSort !== 'FAVOURITES_DESC' ? 1 : 0);
  }
  if (filters.type === 'STUDIO') {
    return (
      (filters.animationStudioOnly ? 1 : 0) +
      (filters.studioSort !== 'FAVOURITES_DESC' ? 1 : 0)
    );
  }
  return (filters.isModerator ? 1 : 0) + (filters.userSort !== 'SEARCH_MATCH' ? 1 : 0);
}

export function SearchPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterOpen, setFilterOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const urlFilters = useMemo(() => parseFiltersFromParams(searchParams), [searchParams]);
  const [searchInput, setSearchInput] = useState(urlFilters.search);
  const debouncedQuery = useDebounce(searchInput, 450);
  const pendingUserEditRef = useRef(false);

  const { allowAdult, isAdultQueryArg } = useIsAdultFilter({ context: 'search' });
  const preferredLanguage = usePreferredTitleLanguage();
  const accessToken = useAuthStore((state) => state.accessToken);
  const viewer = useAuthStore((state) => state.viewer);
  const openLoginPrompt = useLoginPromptStore((state) => state.openLoginPrompt);
  const isAuthenticated = Boolean(accessToken && viewer?.id);

  useEffect(() => {
    pendingUserEditRef.current = false;
    setSearchInput(urlFilters.search);
  }, [urlFilters.search]);

  useEffect(() => {
    if (!pendingUserEditRef.current || debouncedQuery !== searchInput) {
      return;
    }
    pendingUserEditRef.current = false;
    if (debouncedQuery.trim() === urlFilters.search.trim()) {
      return;
    }
    setSearchParams(
      serializeFilters({ ...urlFilters, search: debouncedQuery }),
      { replace: true },
    );
  }, [debouncedQuery, searchInput, urlFilters, setSearchParams]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchViewMode = usePrefsStore((state) => state.searchViewMode);
  const setSearchViewMode = usePrefsStore((state) => state.setSearchViewMode);

  const normalizedSearch = normalizeSearchInput(urlFilters.search);
  useDocumentTitle(normalizedSearch ? `Search: ${normalizedSearch}` : 'Search');
  const isTasteCharacterSort =
    urlFilters.type === 'CHARACTER' && urlFilters.characterSort === 'TASTE_MATCH';
  const isTasteStaffSort =
    urlFilters.type === 'STAFF' && urlFilters.staffSort === 'TASTE_MATCH';
  const isTasteStudioSort =
    urlFilters.type === 'STUDIO' && urlFilters.studioSort === 'TASTE_MATCH';
  const isTasteSortActive =
    isTasteCharacterSort || isTasteStaffSort || isTasteStudioSort;

  const isTasteCharacterBrowse =
    isTasteCharacterSort && normalizedSearch.length === 0 && !urlFilters.isBirthday;
  const isTasteStaffBrowse =
    isTasteStaffSort && normalizedSearch.length === 0 && !urlFilters.isBirthday;
  const isTasteStudioBrowse =
    isTasteStudioSort && normalizedSearch.length === 0;

  const shouldLoadTasteData = isTasteSortActive && isAuthenticated;
  const deepStatsQuery = useViewerDeepStatsQuery(shouldLoadTasteData);
  const animeListQuery = useMyListQuery(
    shouldLoadTasteData ? viewer?.id : undefined,
    'ANIME',
  );
  const mangaListQuery = useMyListQuery(
    shouldLoadTasteData && !isTasteStudioSort ? viewer?.id : undefined,
    'MANGA',
  );

  const animeEntries = useMemo(
    () => flattenCollectionEntries(animeListQuery.data),
    [animeListQuery.data],
  );
  const mangaEntries = useMemo(
    () => flattenCollectionEntries(mangaListQuery.data),
    [mangaListQuery.data],
  );
  const animeStats = deepStatsQuery.data?.statistics?.anime ?? viewer?.statistics?.anime;
  const mangaStats = deepStatsQuery.data?.statistics?.manga ?? viewer?.statistics?.manga;

  const animeProfile = useMemo(() => {
    if (!shouldLoadTasteData) return null;
    return buildTasteProfile({
      mediaType: 'ANIME',
      stats: animeStats,
      entries: animeEntries,
      scoreFormat: viewer?.mediaListOptions?.scoreFormat,
      allowAdult,
    });
  }, [
    shouldLoadTasteData,
    animeStats,
    animeEntries,
    viewer?.mediaListOptions?.scoreFormat,
    allowAdult,
  ]);

  const mangaProfile = useMemo(() => {
    if (!shouldLoadTasteData || isTasteStudioSort) return null;
    return buildTasteProfile({
      mediaType: 'MANGA',
      stats: mangaStats,
      entries: mangaEntries,
      scoreFormat: viewer?.mediaListOptions?.scoreFormat,
      allowAdult,
    });
  }, [
    shouldLoadTasteData,
    isTasteStudioSort,
    mangaStats,
    mangaEntries,
    viewer?.mediaListOptions?.scoreFormat,
    allowAdult,
  ]);

  const tasteContext = useMemo(() => {
    if (!shouldLoadTasteData) return null;
    return buildSearchTasteContext({
      animeProfile,
      mangaProfile,
      animeEntries,
      mangaEntries,
      scoreFormat: viewer?.mediaListOptions?.scoreFormat,
      allowAdult,
    });
  }, [
    shouldLoadTasteData,
    animeProfile,
    mangaProfile,
    animeEntries,
    mangaEntries,
    viewer?.mediaListOptions?.scoreFormat,
    allowAdult,
  ]);

  const isTasteBaseLoading =
    shouldLoadTasteData &&
    (deepStatsQuery.isLoading ||
      animeListQuery.isLoading ||
      (!isTasteStudioSort && mangaListQuery.isLoading));
  const isTasteBaseError =
    shouldLoadTasteData &&
    deepStatsQuery.isError &&
    animeListQuery.isError &&
    (isTasteStudioSort || mangaListQuery.isError);
  const canRunTasteSearch = Boolean(
    shouldLoadTasteData && !isTasteBaseLoading && !isTasteBaseError && tasteContext?.isReady,
  );

  const mediaQuery = useSearchMediaQuery(urlFilters, isAdultQueryArg);
  const charactersQuery = useSearchCharactersQuery(urlFilters, {
    enabled: !isTasteCharacterSort || canRunTasteSearch,
  });
  const tasteMainCharactersQuery = useTasteMainCharactersQuery({
    mediaIds: tasteContext?.topTasteMediaIds ?? [],
    enabled: Boolean(
      isTasteCharacterBrowse &&
        canRunTasteSearch &&
        (tasteContext?.topTasteMediaIds.length ?? 0) > 0,
    ),
  });
  const staffQuery = useSearchStaffQuery(urlFilters, {
    enabled: !isTasteStaffSort || canRunTasteSearch,
  });
  const tasteStaffQuery = useTasteStaffByIdsQuery({
    staffIds: tasteContext?.orderedStaffIds ?? [],
    enabled: Boolean(
      isTasteStaffBrowse &&
        canRunTasteSearch &&
        (tasteContext?.orderedStaffIds.length ?? 0) > 0,
    ),
  });
  const studiosQuery = useSearchStudiosQuery(urlFilters, {
    enabled: !isTasteStudioSort || canRunTasteSearch,
  });
  const tasteStudiosQuery = useTasteStudiosByIdsQuery({
    studioIds: tasteContext?.orderedStudioIds ?? [],
    enabled: Boolean(
      isTasteStudioBrowse &&
        canRunTasteSearch &&
        (tasteContext?.orderedStudioIds.length ?? 0) > 0,
    ),
  });
  const usersQuery = useSearchUsersQuery(urlFilters);

  const mediaItems = useMemo(
    () => mediaQuery.data?.pages.flatMap((page) => page.Page.media) ?? [],
    [mediaQuery.data],
  );
  const characterItems = useMemo(() => {
    if (isTasteCharacterBrowse) {
      return buildMainCharactersFromMedia({
        mediaItems: tasteMainCharactersQuery.data ?? [],
        mediaAffinityById: tasteContext?.mediaAffinityById ?? new Map(),
        allowAdult,
      });
    }
    if (isTasteCharacterSort) {
      return (
        charactersQuery.data?.pages.flatMap((page) =>
          rankCharactersByTaste({
            items: page.Page.characters,
            context: tasteContext,
            allowAdult,
          }),
        ) ?? []
      );
    }
    return charactersQuery.data?.pages.flatMap((page) => page.Page.characters) ?? [];
  }, [
    isTasteCharacterBrowse,
    isTasteCharacterSort,
    tasteMainCharactersQuery.data,
    charactersQuery.data,
    tasteContext,
    allowAdult,
  ]);
  const staffItems = useMemo(() => {
    if (isTasteStaffBrowse) {
      return rankStaffByTaste({
        items: tasteStaffQuery.data ?? [],
        context: tasteContext,
        allowAdult,
        tieBreakByFavourites: true,
      });
    }
    if (isTasteStaffSort) {
      return (
        staffQuery.data?.pages.flatMap((page) =>
          rankStaffByTaste({
            items: page.Page.staff,
            context: tasteContext,
            allowAdult,
          }),
        ) ?? []
      );
    }
    return staffQuery.data?.pages.flatMap((page) => page.Page.staff) ?? [];
  }, [
    isTasteStaffBrowse,
    isTasteStaffSort,
    tasteStaffQuery.data,
    staffQuery.data,
    tasteContext,
    allowAdult,
  ]);
  const studioItems = useMemo(() => {
    const raw = isTasteStudioBrowse
      ? rankStudiosByTaste({
          items: tasteStudiosQuery.data ?? [],
          context: tasteContext,
          allowAdult,
          tieBreakByFavourites: true,
        })
      : isTasteStudioSort
        ? studiosQuery.data?.pages.flatMap((page) =>
            rankStudiosByTaste({
              items: page.Page.studios,
              context: tasteContext,
              allowAdult,
            }),
          ) ?? []
        : studiosQuery.data?.pages.flatMap((page) => page.Page.studios) ?? [];
    return urlFilters.animationStudioOnly
      ? raw.filter((studio) => studio.isAnimationStudio)
      : raw;
  }, [
    isTasteStudioBrowse,
    isTasteStudioSort,
    tasteStudiosQuery.data,
    studiosQuery.data,
    tasteContext,
    allowAdult,
    urlFilters.animationStudioOnly,
  ]);
  const userItems = useMemo(
    () => usersQuery.data?.pages.flatMap((page) => page.Page.users) ?? [],
    [usersQuery.data],
  );

  const resultCount =
    urlFilters.type === 'CHARACTER'
      ? characterItems.length
      : urlFilters.type === 'STAFF'
        ? staffItems.length
        : urlFilters.type === 'STUDIO'
          ? studioItems.length
          : urlFilters.type === 'USER'
            ? userItems.length
            : mediaItems.length;

  const needsUserSearchPrompt =
    urlFilters.type === 'USER' && !urlFilters.search.trim() && !urlFilters.isModerator;
  const needsTasteLoginPrompt = isTasteSortActive && !isAuthenticated;
  const needsTasteColdStartPrompt = Boolean(
    isTasteSortActive &&
      isAuthenticated &&
      !isTasteBaseLoading &&
      !isTasteBaseError &&
      tasteContext &&
      !tasteContext.isReady,
  );
  const needsTasteMissingPoolPrompt = Boolean(
    isTasteSortActive &&
      isAuthenticated &&
      !isTasteBaseLoading &&
      !isTasteBaseError &&
      tasteContext?.isReady &&
      ((isTasteCharacterBrowse && tasteContext.topTasteMediaIds.length === 0) ||
        (isTasteStaffBrowse && tasteContext.orderedStaffIds.length === 0) ||
        (isTasteStudioBrowse && tasteContext.orderedStudioIds.length === 0)),
  );
  const hasPreconditionPrompt =
    needsUserSearchPrompt ||
    needsTasteLoginPrompt ||
    needsTasteColdStartPrompt ||
    needsTasteMissingPoolPrompt;

  const activeInfiniteQuery =
    urlFilters.type === 'CHARACTER'
      ? charactersQuery
      : urlFilters.type === 'STAFF'
        ? staffQuery
        : urlFilters.type === 'STUDIO'
          ? studiosQuery
          : urlFilters.type === 'USER'
            ? usersQuery
            : mediaQuery;

  const isActiveBrowse =
    isTasteCharacterBrowse || isTasteStaffBrowse || isTasteStudioBrowse;
  const activeBrowseQuery = isTasteCharacterBrowse
    ? tasteMainCharactersQuery
    : isTasteStaffBrowse
      ? tasteStaffQuery
      : tasteStudiosQuery;

  const isActiveLoading =
    isTasteBaseLoading ||
    (isActiveBrowse ? activeBrowseQuery.isLoading : activeInfiniteQuery.isLoading);
  const isActiveError =
    isTasteBaseError ||
    (isActiveBrowse ? activeBrowseQuery.isError : activeInfiniteQuery.isError);
  const hasActiveData = isActiveBrowse
    ? Boolean(activeBrowseQuery.data)
    : Boolean(activeInfiniteQuery.data);
  const activeError = isTasteBaseError
    ? (deepStatsQuery.error ?? animeListQuery.error ?? mangaListQuery.error)
    : isActiveBrowse
      ? activeBrowseQuery.error
      : activeInfiniteQuery.error;
  const handleRefetchActive = () => {
    if (isTasteBaseError) {
      void Promise.all([
        deepStatsQuery.refetch(),
        animeListQuery.refetch(),
        ...(!isTasteStudioSort ? [mangaListQuery.refetch()] : []),
      ]);
      return;
    }
    if (isActiveBrowse) {
      void activeBrowseQuery.refetch();
      return;
    }
    void activeInfiniteQuery.refetch();
  };
  const handleFallbackFavourites = () => {
    const next: SearchFilters =
      urlFilters.type === 'CHARACTER'
        ? { ...urlFilters, characterSort: 'FAVOURITES_DESC' }
        : urlFilters.type === 'STAFF'
          ? { ...urlFilters, staffSort: 'FAVOURITES_DESC' }
          : { ...urlFilters, studioSort: 'FAVOURITES_DESC' };
    setSearchParams(serializeFilters(next), { replace: true });
  };

  const activeFilterCount = countActiveFilters(urlFilters);
  const activeTabMeta = SEARCH_TABS.find((t) => t.type === urlFilters.type) ?? SEARCH_TABS[0]!;

  const handleResetFilters = () => {
    pendingUserEditRef.current = false;
    setSearchInput('');
    setSearchParams(
      serializeFilters(createDefaultSearchFilters(urlFilters.type, '')),
      { replace: true },
    );
  };

  const handleSwitchType = (type: SearchEntityType) => {
    pendingUserEditRef.current = false;
    const isPrevMedia = urlFilters.type === 'ANIME' || urlFilters.type === 'MANGA';
    const isNextMedia = type === 'ANIME' || type === 'MANGA';

    if (isPrevMedia && isNextMedia) {
      const nextFilters: SearchFilters = {
        ...createDefaultSearchFilters(type, searchInput),
        status: urlFilters.status,
        year: urlFilters.year,
        genres: urlFilters.genres,
        tags: urlFilters.tags,
        tagCategories: urlFilters.tagCategories,
        sort: urlFilters.sort,
      };
      setSearchParams(serializeFilters(nextFilters), { replace: true });
      return;
    }

    setSearchParams(
      serializeFilters(createDefaultSearchFilters(type, searchInput)),
      { replace: true },
    );
  };

  interface ActiveChip {
    key: string;
    label: string;
    onRemove: () => void;
  }

  const activeChips: ActiveChip[] = [];
  if (urlFilters.type === 'ANIME' || urlFilters.type === 'MANGA') {
    if (urlFilters.format) {
      activeChips.push({
        key: `format-${urlFilters.format}`,
        label: formatMediaFormat(urlFilters.format),
        onRemove: () =>
          setSearchParams(serializeFilters({ ...urlFilters, format: undefined }), {
            replace: true,
          }),
      });
    }
    if (urlFilters.status) {
      activeChips.push({
        key: `status-${urlFilters.status}`,
        label: formatMediaStatus(urlFilters.status),
        onRemove: () =>
          setSearchParams(serializeFilters({ ...urlFilters, status: undefined }), {
            replace: true,
          }),
      });
    }
    if (urlFilters.type === 'ANIME' && urlFilters.season) {
      activeChips.push({
        key: `season-${urlFilters.season}`,
        label: urlFilters.season.charAt(0) + urlFilters.season.slice(1).toLowerCase(),
        onRemove: () =>
          setSearchParams(serializeFilters({ ...urlFilters, season: undefined }), {
            replace: true,
          }),
      });
    }
    if (urlFilters.year) {
      activeChips.push({
        key: `year-${urlFilters.year}`,
        label: String(urlFilters.year),
        onRemove: () =>
          setSearchParams(serializeFilters({ ...urlFilters, year: undefined }), {
            replace: true,
          }),
      });
    }
    for (const genre of urlFilters.genres) {
      activeChips.push({
        key: `genre-${genre}`,
        label: genre,
        onRemove: () =>
          setSearchParams(
            serializeFilters({
              ...urlFilters,
              genres: urlFilters.genres.filter((g) => g !== genre),
            }),
            { replace: true },
          ),
      });
    }
    for (const tag of urlFilters.tags) {
      activeChips.push({
        key: `tag-${tag}`,
        label: `Tag: ${tag}`,
        onRemove: () =>
          setSearchParams(
            serializeFilters({
              ...urlFilters,
              tags: urlFilters.tags.filter((t) => t !== tag),
            }),
            { replace: true },
          ),
      });
    }
    for (const category of urlFilters.tagCategories) {
      activeChips.push({
        key: `tagCat-${category}`,
        label: category,
        onRemove: () =>
          setSearchParams(
            serializeFilters({
              ...urlFilters,
              tagCategories: urlFilters.tagCategories.filter((c) => c !== category),
            }),
            { replace: true },
          ),
      });
    }
    if (urlFilters.sort !== 'TRENDING_DESC') {
      activeChips.push({
        key: `sort-${urlFilters.sort}`,
        label: `Sort: ${urlFilters.sort.replace(/_/g, ' ').toLowerCase()}`,
        onRemove: () =>
          setSearchParams(
            serializeFilters({ ...urlFilters, sort: 'TRENDING_DESC' }),
            { replace: true },
          ),
      });
    }
  } else if (urlFilters.type === 'CHARACTER' || urlFilters.type === 'STAFF') {
    if (urlFilters.isBirthday) {
      activeChips.push({
        key: 'birthday',
        label: 'Birthday Today',
        onRemove: () =>
          setSearchParams(serializeFilters({ ...urlFilters, isBirthday: undefined }), {
            replace: true,
          }),
      });
    }
  } else if (urlFilters.type === 'STUDIO' && urlFilters.animationStudioOnly) {
    activeChips.push({
      key: 'animOnly',
      label: 'Animation Studios Only',
      onRemove: () =>
        setSearchParams(
          serializeFilters({ ...urlFilters, animationStudioOnly: undefined }),
          { replace: true },
        ),
    });
  } else if (urlFilters.type === 'USER' && urlFilters.isModerator) {
    activeChips.push({
      key: 'mod',
      label: 'Moderators Only',
      onRemove: () =>
        setSearchParams(serializeFilters({ ...urlFilters, isModerator: undefined }), {
          replace: true,
        }),
    });
  }

  const isCompactInfoGrid = urlFilters.type === 'STUDIO' || urlFilters.type === 'USER';
  const resultsGridClass =
    searchViewMode === 'list'
      ? 'grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-3'
      : isCompactInfoGrid
        ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 md:gap-4'
        : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-6';

  return (
    <div className="space-y-4 md:space-y-5">
      <header className="space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight md:text-2xl">Search</h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)] md:text-sm">
              Explore Anime, Manga, Characters, Staff, Studios, and Users.
            </p>
          </div>

          <SegmentedTabs
            ariaLabel="Search category"
            value={urlFilters.type}
            options={SEARCH_TABS.map((t) => ({ value: t.type, label: t.label }))}
            onChange={handleSwitchType}
            stretch
            className="no-scrollbar w-full overflow-x-auto p-0.5 sm:gap-1 sm:p-1 lg:inline-flex lg:w-auto lg:overflow-visible"
            tabClassName="shrink-0 px-2 py-1.5 text-[11px] sm:px-3 sm:text-xs"
          />
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <SearchIcon
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)] sm:left-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              value={searchInput}
              onChange={(e) => {
                pendingUserEditRef.current = true;
                setSearchInput(e.target.value);
              }}
              placeholder={activeTabMeta.placeholder}
              aria-label="Search AniList catalog"
              className="min-h-11 w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-surface)] pl-9 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-token-xs focus-visible:border-[var(--border-focus)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] sm:pl-10"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  pendingUserEditRef.current = false;
                  setSearchInput('');
                  setSearchParams(
                    serializeFilters({ ...urlFilters, search: '' }),
                    { replace: true },
                  );
                }}
                className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>

          <ViewModeToggle
            mode={searchViewMode}
            onToggle={() =>
              void setSearchViewMode(searchViewMode === 'grid' ? 'list' : 'grid')
            }
            size="md"
          />

          <Button
            variant="secondary"
            onClick={() => setFilterOpen(true)}
            leftIcon={<SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />}
            className="shrink-0 px-3 sm:px-4"
          >
            <span>Filters</span>
            {activeFilterCount > 0 ? (
              <span className="tabular-nums rounded-full bg-[var(--accent-solid)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
        </div>

        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remove filter ${chip.label}`}
                className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)] transition-crisp hover:opacity-85"
              >
                <span>{chip.label}</span>
                <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}
      </header>

      {needsUserSearchPrompt ? (
        <EmptyState
          icon={<Users className="h-6 w-6" strokeWidth={1.75} />}
          title="Search AniList users"
          description="Type a username above to find public profiles and lists, or open Filters to browse AniList moderators."
        />
      ) : null}

      {needsTasteLoginPrompt ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" strokeWidth={1.75} />}
          title="Sign in with AniList to use Taste Match"
          description="Connect your AniList account so Search can order results by your personal Taste DNA."
          actionLabel="Login with AniList"
          onAction={() =>
            openLoginPrompt(
              'Sign in with AniList to personalize Search sorting with your Taste DNA.',
              location.pathname + location.search,
            )
          }
        />
      ) : null}

      {needsTasteColdStartPrompt ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" strokeWidth={1.75} />}
          title="Not enough Taste DNA yet"
          description="Track at least 3 anime or manga titles to unlock Taste Match sorting."
          actionLabel="Sort by Most Favourited"
          onAction={handleFallbackFavourites}
        />
      ) : null}

      {needsTasteMissingPoolPrompt ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" strokeWidth={1.75} />}
          title="No Taste DNA matches yet"
          description="Try typing a search keyword or switch back to Most Favourited to browse the full catalog."
          actionLabel="Sort by Most Favourited"
          onAction={handleFallbackFavourites}
        />
      ) : null}

      {!hasPreconditionPrompt && isActiveLoading && !hasActiveData ? (
        searchViewMode === 'list' ? (
          <div className={resultsGridClass}>
            {Array.from({ length: 8 }).map((_, idx) => (
              <MediaRowSkeleton key={idx} layout="list" />
            ))}
          </div>
        ) : (
          <div className={resultsGridClass}>
            {Array.from({ length: 12 }).map((_, idx) => (
              <MediaCardSkeleton key={idx} />
            ))}
          </div>
        )
      ) : null}

      {!hasPreconditionPrompt && isActiveError && !hasActiveData ? (
        <ErrorState
          isOffline={activeError instanceof NetworkError}
          message={
            activeError instanceof Error
              ? activeError.message
              : 'Unable to fetch search results.'
          }
          onRetry={handleRefetchActive}
        />
      ) : null}

      {!hasPreconditionPrompt &&
        !isActiveLoading &&
        hasActiveData &&
        resultCount === 0 ? (
        <EmptyState
          icon={<SearchIcon className="h-6 w-6" strokeWidth={1.75} />}
          title="No results found"
          description="No entries match your current query or filters. Try adjusting or resetting them."
          actionLabel="Reset Filters"
          onAction={handleResetFilters}
        />
      ) : null}

      {!hasPreconditionPrompt && resultCount > 0 ? (
        <>
          <h2 className="sr-only">Search results</h2>
          {urlFilters.type === 'ANIME' || urlFilters.type === 'MANGA' ? (
            <div className={resultsGridClass}>
              {mediaItems.map((item) => (
                <MediaCard
                  key={item.id}
                  media={item}
                  preferredLanguage={preferredLanguage}
                  subtitleHint={getSearchCardHint(
                    item,
                    urlFilters.search,
                    preferredLanguage,
                    item.matchedCharacterName,
                  )}
                  layout={searchViewMode}
                  onSelect={(media) => navigate(`/media/${media.id}`)}
                />
              ))}
            </div>
          ) : null}

          {urlFilters.type === 'CHARACTER' ? (
            <div className={resultsGridClass}>
              {characterItems.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  preferredLanguage={preferredLanguage}
                  allowAdult={allowAdult}
                  layout={searchViewMode}
                  onSelect={(c) => navigate(`/character/${c.id}`)}
                />
              ))}
            </div>
          ) : null}

          {urlFilters.type === 'STAFF' ? (
            <div className={resultsGridClass}>
              {staffItems.map((member) => (
                <StaffCard
                  key={member.id}
                  staff={member}
                  layout={searchViewMode}
                  onSelect={(s) => navigate(`/staff/${s.id}`)}
                />
              ))}
            </div>
          ) : null}

          {urlFilters.type === 'STUDIO' ? (
            <div className={resultsGridClass}>
              {studioItems.map((studio) => (
                <StudioCard
                  key={studio.id}
                  studio={studio}
                  layout={searchViewMode}
                  onSelect={(st) => navigate(`/studio/${st.id}`)}
                />
              ))}
            </div>
          ) : null}

          {urlFilters.type === 'USER' ? (
            <div className={resultsGridClass}>
              {userItems.map((user) => (
                <UserCard
                  key={user.id}
                  user={user}
                  layout={searchViewMode}
                  onSelect={(u) => navigate(`/user/${encodeURIComponent(u.name)}`)}
                />
              ))}
            </div>
          ) : null}

          {!isActiveBrowse && isActiveError ? (
            <ErrorState
              isOffline={activeError instanceof NetworkError}
              title="Unable to load more results"
              message={
                activeError instanceof Error
                  ? activeError.message
                  : 'Unable to fetch the next page.'
              }
              onRetry={() => void activeInfiniteQuery.fetchNextPage()}
            />
          ) : !isActiveBrowse && activeInfiniteQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                isLoading={activeInfiniteQuery.isFetchingNextPage}
                onClick={() => void activeInfiniteQuery.fetchNextPage()}
              >
                Load More
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filters={{ ...urlFilters, search: searchInput }}
        allowAdult={allowAdult}
        onApply={(next) => {
          pendingUserEditRef.current = false;
          setSearchParams(serializeFilters(next), { replace: true });
        }}
        onReset={handleResetFilters}
      />
    </div>
  );
}
