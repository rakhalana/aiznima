import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ExternalLink, LogIn } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useLoginPromptStore } from '@/features/auth/stores/useLoginPromptStore';
import { useUpdateUserMutation } from '@/features/profile/api/profileQueries';
import { openExternalUrl } from '@/platform';
import { UnauthorizedError } from '@/shared/api/graphqlClient';
import type { UserProfile } from '@/shared/api/types';
import { BottomSheetOrModal } from '@/shared/components/BottomSheetOrModal';
import { Button } from '@/shared/components/Button';
import { useToastStore } from '@/shared/stores/useToastStore';
import {
  clearPendingDraft,
  readPendingDraft,
  savePendingDraft,
} from '@/shared/utils/pendingDraft';

interface EditProfileModalProps {
  open: boolean;
  onClose: () => void;
  viewer: UserProfile;
}

interface PendingProfileDraft {
  about: string;
  profileColor: string;
}

const PROFILE_COLORS = [
  { id: 'blue', label: 'Blue', swatch: 'bg-blue-600' },
  { id: 'purple', label: 'Purple', swatch: 'bg-purple-600' },
  { id: 'pink', label: 'Pink', swatch: 'bg-pink-600' },
  { id: 'orange', label: 'Orange', swatch: 'bg-orange-500' },
  { id: 'red', label: 'Red', swatch: 'bg-red-600' },
  { id: 'green', label: 'Green', swatch: 'bg-emerald-600' },
  { id: 'gray', label: 'Slate', swatch: 'bg-slate-600' },
] as const;

function stripSimpleHtmlForDraft(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function EditProfileModal({ open, onClose, viewer }: EditProfileModalProps) {
  const formId = useId();
  const location = useLocation();
  const addToast = useToastStore((state) => state.addToast);
  const openLoginPrompt = useLoginPromptStore((state) => state.openLoginPrompt);
  const updateUser = useUpdateUserMutation();
  const draftKey = `edit-profile:${viewer.id}`;

  const [about, setAbout] = useState('');
  const [profileColor, setProfileColor] = useState('blue');
  const [authError, setAuthError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const initialAboutRef = useRef('');

  useEffect(() => {
    if (!open) return;
    const initialAbout =
      viewer.aboutRaw !== undefined
        ? (viewer.aboutRaw ?? '')
        : stripSimpleHtmlForDraft(viewer.about);
    initialAboutRef.current = initialAbout;

    const restored = readPendingDraft<PendingProfileDraft>(draftKey);
    if (restored) {
      setAbout(restored.about);
      setProfileColor(restored.profileColor);
    } else {
      setAbout(initialAbout);
      setProfileColor(viewer.options?.profileColor ?? 'blue');
    }

    setAuthError(null);
    setFormError(null);
    // Only hydrate draft when opening the modal (AF-02 preserves draft across 401/background updates).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleClose = () => {
    clearPendingDraft(draftKey);
    onClose();
  };

  const handleRequestReAuth = () => {
    savePendingDraft<PendingProfileDraft>(draftKey, { about, profileColor });
    openLoginPrompt(
      'Re-authenticate with AniList to save your profile draft.',
      location.pathname + location.search,
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setFormError(null);

    try {
      const payload: { about?: string; profileColor: string } = {
        profileColor,
      };
      if (about !== initialAboutRef.current) {
        payload.about = about;
      }

      await updateUser.mutateAsync(payload);
      clearPendingDraft(draftKey);
      addToast({ variant: 'success', message: 'Profile updated.' });
      onClose();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setAuthError(
          'Your session expired. Log in again without closing this editor to keep your draft.',
        );
      } else {
        setFormError(
          err instanceof Error ? err.message : 'Unable to save profile changes.',
        );
      }
    }
  };

  const footerContent = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => void openExternalUrl('https://anilist.co/settings')}
        leftIcon={<ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />}
      >
        Avatar / Banner on AniList
      </Button>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={updateUser.isPending}
          onClick={handleClose}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          isLoading={updateUser.isPending}
        >
          Save Profile
        </Button>
      </div>
    </div>
  );

  return (
    <BottomSheetOrModal
      open={open}
      onClose={handleClose}
      title="Edit Profile"
      footer={footerContent}
    >
      <form id={formId} onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {authError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-[var(--status-paused-bg)] p-3 text-xs font-medium text-[var(--status-paused-text)]"
          >
            <span>{authError}</span>
            <Button
              type="button"
              size="sm"
              variant="primary"
              leftIcon={<LogIn className="h-3.5 w-3.5" strokeWidth={1.75} />}
              onClick={handleRequestReAuth}
            >
              Log in again
            </Button>
          </div>
        ) : null}

        {formError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200/70 bg-[var(--error-bg)] p-3 text-xs font-medium text-[var(--error-text)]"
          >
            {formError}
          </div>
        ) : null}

        <label className="block space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
          <span>Bio / About (Markdown supported)</span>
          <textarea
            rows={4}
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            placeholder="Write a short bio for your AniList profile..."
            className="w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] p-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            AniList Profile Color
          </span>
          <div className="flex flex-wrap gap-2">
            {PROFILE_COLORS.map((c) => {
              const selected = profileColor === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setProfileColor(c.id)}
                  aria-pressed={selected}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-crisp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                      : 'border-[var(--border-input)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${c.swatch}`} aria-hidden="true" />
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </BottomSheetOrModal>
  );
}
