import { useState } from 'react';
import { BarChart3, LayoutGrid, Search } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthGuard } from '@/app/layouts/AuthGuard';
import { useViewerQuery } from '@/features/auth/api/viewerQuery';
import { EditProfileModal } from '@/features/profile/components/EditProfileModal';
import { ProfileDeepStatsPanel } from '@/features/profile/components/ProfileDeepStatsPanel';
import { ProfileHeaderAndStats } from '@/features/profile/components/ProfileHeaderAndStats';
import { NetworkError } from '@/shared/api/graphqlClient';
import type { ScoreFormat } from '@/shared/api/types';
import { Button } from '@/shared/components/Button';
import { SegmentedTabs } from '@/shared/components/SegmentedTabs';
import { DetailSkeleton } from '@/shared/components/Skeleton';
import { ErrorState } from '@/shared/components/StateFeedback';
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle';
import { useIsAdultFilter } from '@/shared/hooks/useIsAdultFilter';
import { usePreferredTitleLanguage } from '@/shared/hooks/usePreferredTitleLanguage';
import { useAuthStore } from '@/shared/stores/useAuthStore';

type ProfileTab = 'OVERVIEW' | 'DEEP_STATS';

function AuthenticatedProfileContent() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewer = useAuthStore((state) => state.viewer);
  const viewerQuery = useViewerQuery({ enabled: !viewer });
  const { allowAdult } = useIsAdultFilter();
  const preferredLanguage = usePreferredTitleLanguage();
  const [editOpen, setEditOpen] = useState(false);

  const activeTab: ProfileTab =
    searchParams.get('tab') === 'DEEP_STATS' ? 'DEEP_STATS' : 'OVERVIEW';
  const setActiveTab = (nextTab: ProfileTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'OVERVIEW') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', nextTab);
    }
    setSearchParams(nextParams, { replace: true });
  };

  if (!viewer && viewerQuery.isError) {
    return (
      <ErrorState
        isOffline={viewerQuery.error instanceof NetworkError}
        message={
          viewerQuery.error instanceof Error
            ? viewerQuery.error.message
            : 'Unable to load your AniList profile.'
        }
        onRetry={() => void viewerQuery.refetch()}
      />
    );
  }

  if (!viewer) {
    return <DetailSkeleton />;
  }

  const scoreFormat: ScoreFormat =
    viewer.mediaListOptions?.scoreFormat ?? 'POINT_100';

  const tabBar = (
    <SegmentedTabs
      ariaLabel="Profile sections"
      value={activeTab}
      onChange={setActiveTab}
      options={[
        {
          value: 'OVERVIEW',
          label: 'Overview',
          icon: <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />,
        },
        {
          value: 'DEEP_STATS',
          label: 'Deep Stats',
          icon: <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />,
        },
      ]}
    />
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <ProfileHeaderAndStats
        user={viewer}
        preferredLanguage={preferredLanguage}
        allowAdult={allowAdult}
        canEdit
        middleSlot={tabBar}
        hideOverviewBody={activeTab === 'DEEP_STATS'}
        onEdit={() => setEditOpen(true)}
        onSelectMedia={(media) => navigate(`/media/${media.id}`)}
      />

      {activeTab === 'DEEP_STATS' ? (
        <ProfileDeepStatsPanel
          preferredLanguage={preferredLanguage}
          scoreFormat={scoreFormat}
        />
      ) : null}

      <EditProfileModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        viewer={viewer}
      />
    </div>
  );
}

export function ProfilePage() {
  const navigate = useNavigate();
  useDocumentTitle('Profile');

  return (
    <AuthGuard
      title="Your AniList Profile"
      description="Log in with AniList to view your anime/manga stats, favorites, and update your profile preferences."
      secondarySlot={
        <div className="flex flex-col items-center gap-2 pt-1">
          <p className="text-xs text-[var(--text-muted)]">
            Looking up someone else&apos;s public AniList profile?
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => navigate('/search?type=USER')}
            leftIcon={<Search className="h-3.5 w-3.5" strokeWidth={1.75} />}
          >
            Search Users
          </Button>
        </div>
      }
    >
      <AuthenticatedProfileContent />
    </AuthGuard>
  );
}
