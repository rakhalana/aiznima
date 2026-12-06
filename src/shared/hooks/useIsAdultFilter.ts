import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';

export interface AdultFilterOptions {
  context?: 'general' | 'search';
}

/**
 * AniList GraphQL Page.media(isAdult):
 * - Passing `false` filters out adult entries.
 * - Passing `undefined` allows both adult and non-adult entries.
 */
export function useIsAdultFilter(options?: AdultFilterOptions): {
  allowAdult: boolean;
  isAdultQueryArg: false | undefined;
} {
  const viewer = useAuthStore((state) => state.viewer);
  const accessToken = useAuthStore((state) => state.accessToken);
  const guestShowAdult = usePrefsStore((state) => state.guestShowAdult);

  let allowAdult = false;
  if (accessToken) {
    if (viewer?.options) {
      allowAdult =
        options?.context === 'search'
          ? Boolean(
              viewer.options.displayAdultContent &&
                viewer.options.includeAdultContentInSearch,
            )
          : Boolean(viewer.options.displayAdultContent);
    }
  } else {
    allowAdult = guestShowAdult;
  }

  return {
    allowAdult,
    isAdultQueryArg: allowAdult ? undefined : false,
  };
}
