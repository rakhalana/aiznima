import { useAuthStore } from '@/shared/stores/useAuthStore';
import { usePrefsStore } from '@/shared/stores/usePrefsStore';
import type { UserTitleLanguage } from '@/shared/api/types';

export function usePreferredTitleLanguage(): UserTitleLanguage {
  const viewerLanguage = useAuthStore(
    (state) => state.viewer?.options?.titleLanguage,
  );
  const accessToken = useAuthStore((state) => state.accessToken);
  const guestTitleLanguage = usePrefsStore((state) => state.guestTitleLanguage);

  if (accessToken && viewerLanguage) {
    return viewerLanguage;
  }
  return guestTitleLanguage;
}
