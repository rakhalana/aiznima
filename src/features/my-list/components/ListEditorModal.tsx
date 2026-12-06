import { useEffect, useId, useState, type FormEvent } from 'react';
import { LogIn, Trash2 } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useLoginPromptStore } from '@/features/auth/stores/useLoginPromptStore';
import {
  useDeleteMediaListEntryMutation,
  useSaveMediaListEntryMutation,
} from '@/features/my-list/api/myListQueries';
import { UnauthorizedError } from '@/shared/api/graphqlClient';
import type {
  FuzzyDate,
  MediaListEntrySummary,
  MediaListStatus,
  MediaSummary,
  ScoreFormat,
} from '@/shared/api/types';
import { BottomSheetOrModal } from '@/shared/components/BottomSheetOrModal';
import { Button } from '@/shared/components/Button';
import { SelectDropdown } from '@/shared/components/SelectDropdown';
import { usePreferredTitleLanguage } from '@/shared/hooks/usePreferredTitleLanguage';
import { useAuthStore } from '@/shared/stores/useAuthStore';
import { useToastStore } from '@/shared/stores/useToastStore';
import {
  formatFuzzyDate,
  formatListStatusLabel,
  formatMediaTitle,
} from '@/shared/utils/formatters';
import {
  clearPendingDraft,
  readPendingDraft,
  savePendingDraft,
} from '@/shared/utils/pendingDraft';

interface ListEditorModalProps {
  open: boolean;
  onClose: () => void;
  media: MediaSummary;
  entry: MediaListEntrySummary | null | undefined;
}

interface PendingListEditorDraft {
  status: MediaListStatus;
  scoreInput: string;
  progressInput: string;
  progressVolumesInput: string;
  repeatInput: string;
  startedAt: string;
  completedAt: string;
  clearedStartedAt: boolean;
  clearedCompletedAt: boolean;
  notes: string;
  isPrivate: boolean;
  selectedCustomLists: string[];
}

const ALL_STATUSES: MediaListStatus[] = [
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'PAUSED',
  'DROPPED',
  'REPEATING',
];

const SCORE_CONFIG: Record<
  ScoreFormat,
  { max: number; step: number; label: string }
> = {
  POINT_100: { max: 100, step: 1, label: 'Score (0 – 100)' },
  POINT_10_DECIMAL: { max: 10, step: 0.1, label: 'Score (0.0 – 10.0)' },
  POINT_10: { max: 10, step: 1, label: 'Score (0 – 10)' },
  POINT_5: { max: 5, step: 1, label: 'Score (0 – 5)' },
  POINT_3: { max: 3, step: 1, label: 'Rating (1 – 3)' },
};

const POINT_3_LABELS: Record<number, string> = {
  0: 'Unscored',
  1: '1 · Disliked',
  2: '2 · Okay',
  3: '3 · Liked',
};

const EMPTY_FUZZY_DATE: FuzzyDate = { year: null, month: null, day: null };

function hasAnyFuzzyDatePart(date: FuzzyDate | null | undefined): boolean {
  return Boolean(date && (date.year || date.month || date.day));
}

function isPartialFuzzyDate(date: FuzzyDate | null | undefined): boolean {
  return hasAnyFuzzyDatePart(date) && !(date?.year && date?.month && date?.day);
}

function fuzzyToInputValue(date: FuzzyDate | null | undefined): string {
  if (!date?.year || !date.month || !date.day) {
    return '';
  }
  const mm = String(date.month).padStart(2, '0');
  const dd = String(date.day).padStart(2, '0');
  return `${date.year}-${mm}-${dd}`;
}

function inputValueToFuzzy(value: string): FuzzyDate | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) return undefined;
  return { year: y, month: m, day: d };
}

function clampInitialScore(rawScore: number | null | undefined, format: ScoreFormat): number {
  if (!rawScore || rawScore <= 0) return 0;
  const max = SCORE_CONFIG[format].max;
  if (rawScore > max && max <= 10) {
    if (format === 'POINT_10_DECIMAL') {
      return Math.min(max, Math.round(rawScore) / 10);
    }
    return Math.min(max, Math.round((rawScore / 100) * max));
  }
  return Math.min(max, rawScore);
}

function extractInitialCustomLists(
  customListsMap: Record<string, boolean> | null | undefined,
): string[] {
  if (!customListsMap) {
    return [];
  }
  return Object.entries(customListsMap)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([name]) => name);
}

export function ListEditorModal({
  open,
  onClose,
  media,
  entry,
}: ListEditorModalProps) {
  const formId = useId();
  const dateErrorId = useId();
  const location = useLocation();
  const viewer = useAuthStore((state) => state.viewer);
  const openLoginPrompt = useLoginPromptStore((state) => state.openLoginPrompt);
  const addToast = useToastStore((state) => state.addToast);
  const preferredLanguage = usePreferredTitleLanguage();

  const scoreFormat: ScoreFormat = viewer?.mediaListOptions?.scoreFormat ?? 'POINT_100';
  const scoreMeta = SCORE_CONFIG[scoreFormat];
  const maxProgress = media.type === 'MANGA' ? media.chapters : media.episodes;
  const availableCustomLists =
    (media.type === 'MANGA'
      ? viewer?.mediaListOptions?.mangaList?.customLists
      : viewer?.mediaListOptions?.animeList?.customLists) ?? [];
  const draftStorageKey = `list-editor:${media.id}`;

  const [status, setStatus] = useState<MediaListStatus>('CURRENT');
  const [scoreInput, setScoreInput] = useState('0');
  const [progressInput, setProgressInput] = useState('0');
  const [progressVolumesInput, setProgressVolumesInput] = useState('0');
  const [repeatInput, setRepeatInput] = useState('0');
  const [startedAt, setStartedAt] = useState('');
  const [completedAt, setCompletedAt] = useState('');
  const [clearedStartedAt, setClearedStartedAt] = useState(false);
  const [clearedCompletedAt, setClearedCompletedAt] = useState(false);
  const [notes, setNotes] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [selectedCustomLists, setSelectedCustomLists] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);
  const [formErrorMessage, setFormErrorMessage] = useState<string | null>(null);

  const saveMutation = useSaveMediaListEntryMutation();
  const deleteMutation = useDeleteMediaListEntryMutation();

  useEffect(() => {
    if (!open) return;

    const restored = readPendingDraft<PendingListEditorDraft>(draftStorageKey);
    if (restored) {
      setStatus(restored.status);
      setScoreInput(restored.scoreInput);
      setProgressInput(restored.progressInput);
      setProgressVolumesInput(restored.progressVolumesInput);
      setRepeatInput(restored.repeatInput);
      setStartedAt(restored.startedAt);
      setCompletedAt(restored.completedAt);
      setClearedStartedAt(restored.clearedStartedAt);
      setClearedCompletedAt(restored.clearedCompletedAt);
      setNotes(restored.notes);
      setIsPrivate(restored.isPrivate);
      setSelectedCustomLists(restored.selectedCustomLists);
    } else {
      setStatus(entry?.status ?? 'CURRENT');
      setScoreInput(String(clampInitialScore(entry?.score, scoreFormat)));
      setProgressInput(String(entry?.progress ?? 0));
      setProgressVolumesInput(String(entry?.progressVolumes ?? 0));
      setRepeatInput(String(entry?.repeat ?? 0));
      setStartedAt(fuzzyToInputValue(entry?.startedAt));
      setCompletedAt(fuzzyToInputValue(entry?.completedAt));
      setClearedStartedAt(false);
      setClearedCompletedAt(false);
      setNotes(entry?.notes ?? '');
      setIsPrivate(Boolean(entry?.private));
      setSelectedCustomLists(extractInitialCustomLists(entry?.customLists));
    }

    setConfirmDelete(false);
    setAuthErrorMessage(null);
    setFormErrorMessage(null);
    // Only reset draft when opening the modal or switching the target entry/media (AF-02).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, media.id, entry?.id]);

  const title = formatMediaTitle(media.title, preferredLanguage);
  const isBusy = saveMutation.isPending || deleteMutation.isPending;

  const parsedScore = Number.parseFloat(scoreInput);
  const normalizedScore =
    scoreInput.trim() === '' || Number.isNaN(parsedScore) ? 0 : parsedScore;
  const parsedProgress = Number.parseInt(progressInput, 10);
  const parsedVolumes = Number.parseInt(progressVolumesInput, 10);
  const parsedRepeat = Number.parseInt(repeatInput, 10);

  const hasDateOrderError = Boolean(startedAt && completedAt && completedAt < startedAt);
  const hasScoreError =
    scoreFormat !== 'POINT_3' &&
    scoreInput.trim() !== '' &&
    (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > scoreMeta.max);

  const handleRequestReAuth = () => {
    savePendingDraft<PendingListEditorDraft>(draftStorageKey, {
      status,
      scoreInput,
      progressInput,
      progressVolumesInput,
      repeatInput,
      startedAt,
      completedAt,
      clearedStartedAt,
      clearedCompletedAt,
      notes,
      isPrivate,
      selectedCustomLists,
    });
    openLoginPrompt(
      'Re-authenticate with AniList to save your draft.',
      location.pathname + location.search,
    );
  };

  const handleClose = () => {
    clearPendingDraft(draftStorageKey);
    onClose();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthErrorMessage(null);
    setFormErrorMessage(null);

    if (hasScoreError) {
      setFormErrorMessage(`Score must be between 0 and ${scoreMeta.max}.`);
      return;
    }
    if (hasDateOrderError) {
      setFormErrorMessage('Finish date cannot be earlier than start date.');
      return;
    }

    const safeProgress = Math.max(0, Number.isNaN(parsedProgress) ? 0 : parsedProgress);
    const boundedProgress = maxProgress ? Math.min(maxProgress, safeProgress) : safeProgress;
    const safeVolumes = Math.max(0, Number.isNaN(parsedVolumes) ? 0 : parsedVolumes);
    const boundedVolumes =
      media.type === 'MANGA' && media.volumes
        ? Math.min(media.volumes, safeVolumes)
        : safeVolumes;
    const safeRepeat = Math.max(0, Number.isNaN(parsedRepeat) ? 0 : parsedRepeat);

    const parsedStart = inputValueToFuzzy(startedAt);
    const parsedEnd = inputValueToFuzzy(completedAt);
    const hadExistingStart = hasAnyFuzzyDatePart(entry?.startedAt);
    const hadExistingEnd = hasAnyFuzzyDatePart(entry?.completedAt);

    const startedAtPayload = parsedStart
      ? parsedStart
      : clearedStartedAt || (hadExistingStart && !isPartialFuzzyDate(entry?.startedAt))
        ? EMPTY_FUZZY_DATE
        : undefined;
    const completedAtPayload = parsedEnd
      ? parsedEnd
      : clearedCompletedAt || (hadExistingEnd && !isPartialFuzzyDate(entry?.completedAt))
        ? EMPTY_FUZZY_DATE
        : undefined;

    const trimmedNotes = notes.trim();
    const notesPayload =
      trimmedNotes.length > 0 || entry?.id ? trimmedNotes : undefined;

    try {
      await saveMutation.mutateAsync({
        id: entry?.id,
        mediaId: media.id,
        status,
        score: Math.max(0, Math.min(scoreMeta.max, normalizedScore)),
        progress: boundedProgress,
        progressVolumes: media.type === 'MANGA' ? boundedVolumes : undefined,
        repeat: safeRepeat,
        private: isPrivate,
        notes: notesPayload,
        customLists: availableCustomLists.length > 0 ? selectedCustomLists : undefined,
        startedAt: startedAtPayload,
        completedAt: completedAtPayload,
      });
      clearPendingDraft(draftStorageKey);
      addToast({ variant: 'success', message: `Saved "${title}" to your list.` });
      onClose();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        // AF-02: Keep modal & draft open cleanly so the user can re-auth without losing changes
        setAuthErrorMessage(
          'Your session expired. Log in again below without closing this editor.',
        );
      } else {
        setFormErrorMessage(
          err instanceof Error ? err.message : 'Unable to save changes. Please try again.',
        );
      }
    }
  };

  const handleDelete = async () => {
    if (!entry?.id) return;
    setAuthErrorMessage(null);
    setFormErrorMessage(null);

    try {
      await deleteMutation.mutateAsync({
        id: entry.id,
        mediaId: media.id,
        type: media.type,
        userId: viewer?.id,
      });
      clearPendingDraft(draftStorageKey);
      addToast({ variant: 'info', message: `Removed "${title}" from your list.` });
      onClose();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setAuthErrorMessage(
          'Your session expired. Log in again below without closing this editor.',
        );
      } else {
        setFormErrorMessage(
          err instanceof Error ? err.message : 'Unable to delete entry. Please try again.',
        );
      }
    }
  };

  const stepProgress = (delta: number) => {
    const base = Number.isNaN(parsedProgress) ? 0 : Math.max(0, parsedProgress);
    const next = Math.max(0, base + delta);
    setProgressInput(String(maxProgress ? Math.min(maxProgress, next) : next));
  };

  const partialStartLabel =
    !startedAt && !clearedStartedAt && isPartialFuzzyDate(entry?.startedAt)
      ? formatFuzzyDate(entry?.startedAt)
      : null;
  const partialEndLabel =
    !completedAt && !clearedCompletedAt && isPartialFuzzyDate(entry?.completedAt)
      ? formatFuzzyDate(entry?.completedAt)
      : null;

  const footerContent = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {entry?.id ? (
        confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="danger"
              size="sm"
              isLoading={deleteMutation.isPending}
              onClick={() => void handleDelete()}
            >
              Confirm Delete
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={isBusy}
            onClick={() => setConfirmDelete(true)}
            leftIcon={<Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />}
          >
            Delete Entry
          </Button>
        )
      ) : (
        <span />
      )}

      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" disabled={isBusy} onClick={handleClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          isLoading={saveMutation.isPending}
        >
          Save Entry
        </Button>
      </div>
    </div>
  );

  const inputClassName =
    'tabular-nums h-10 w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-token-xs focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]';

  return (
    <BottomSheetOrModal
      open={open}
      onClose={handleClose}
      title={entry ? 'Edit List Entry' : 'Add to List'}
      footer={footerContent}
    >
      <form id={formId} onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <p className="text-xs font-semibold text-[var(--text-secondary)]">{title}</p>

        {authErrorMessage ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-[var(--status-paused-bg)] p-3 text-xs font-medium text-[var(--status-paused-text)]"
          >
            <span>{authErrorMessage}</span>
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

        {formErrorMessage ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200/70 bg-[var(--error-bg)] p-3 text-xs font-medium text-[var(--error-text)]"
          >
            {formErrorMessage}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <SelectDropdown
            label="Status"
            value={status}
            options={ALL_STATUSES.map((opt) => ({
              value: opt,
              label: formatListStatusLabel(opt, media.type),
            }))}
            onChange={(nextStatus) => setStatus(nextStatus)}
          />

          {scoreFormat === 'POINT_3' ? (
            <SelectDropdown
              label={scoreMeta.label}
              value={String(Math.round(normalizedScore))}
              options={[0, 1, 2, 3].map((val) => ({
                value: String(val),
                label: POINT_3_LABELS[val],
              }))}
              onChange={(nextScore) => setScoreInput(nextScore)}
            />
          ) : (
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <span>{scoreMeta.label}</span>
              <input
                type="number"
                min={0}
                max={scoreMeta.max}
                step={scoreMeta.step}
                value={scoreInput}
                aria-invalid={hasScoreError || undefined}
                onChange={(e) => setScoreInput(e.target.value)}
                onBlur={() => {
                  if (scoreInput.trim() === '' || Number.isNaN(parsedScore)) {
                    setScoreInput('0');
                  } else {
                    const clamped = Math.max(0, Math.min(scoreMeta.max, parsedScore));
                    setScoreInput(String(clamped));
                  }
                }}
                className={inputClassName}
              />
            </label>
          )}
        </div>

        <div
          className={
            media.type === 'MANGA'
              ? 'grid grid-cols-2 items-end gap-2.5 sm:grid-cols-3 sm:gap-3'
              : 'grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-end gap-2.5 sm:grid-cols-2 sm:gap-3'
          }
        >
          <div
            className={`min-w-0 flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)] ${
              media.type === 'MANGA' ? 'col-span-2 sm:col-span-1' : ''
            }`}
          >
            <label htmlFor="editor-progress" className="truncate">
              {media.type === 'MANGA' ? 'Chapters' : 'Episodes'}{' '}
              {maxProgress ? `(of ${maxProgress})` : ''}
            </label>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Decrease progress"
                onClick={() => stepProgress(-1)}
                className="h-10 w-10 shrink-0 px-0!"
              >
                -
              </Button>
              <input
                id="editor-progress"
                type="number"
                min={0}
                max={maxProgress ?? undefined}
                value={progressInput}
                onChange={(e) => setProgressInput(e.target.value)}
                onBlur={() => {
                  const val = Number.parseInt(progressInput, 10);
                  const next = Number.isNaN(val) ? 0 : Math.max(0, val);
                  setProgressInput(String(maxProgress ? Math.min(maxProgress, next) : next));
                }}
                className="tabular-nums h-10 min-w-0 flex-1 rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2 text-center text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Increase progress"
                onClick={() => stepProgress(1)}
                className="h-10 w-10 shrink-0 px-0!"
              >
                +
              </Button>
            </div>
          </div>

          {media.type === 'MANGA' ? (
            <label className="min-w-0 flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <span className="truncate">Volumes</span>
              <input
                type="number"
                min={0}
                max={media.volumes ?? undefined}
                value={progressVolumesInput}
                onChange={(e) => setProgressVolumesInput(e.target.value)}
                onBlur={() => {
                  const val = Number.parseInt(progressVolumesInput, 10);
                  const next = Number.isNaN(val) ? 0 : Math.max(0, val);
                  setProgressVolumesInput(
                    String(media.volumes ? Math.min(media.volumes, next) : next),
                  );
                }}
                className={inputClassName}
              />
            </label>
          ) : null}

          <label className="min-w-0 flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            <span className="truncate">
              {media.type === 'MANGA' ? 'Total Rereads' : 'Total Rewatches'}
            </span>
            <input
              type="number"
              min={0}
              value={repeatInput}
              onChange={(e) => setRepeatInput(e.target.value)}
              onBlur={() => {
                const val = Number.parseInt(repeatInput, 10);
                setRepeatInput(String(Number.isNaN(val) ? 0 : Math.max(0, val)));
              }}
              className={inputClassName}
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <span>Start Date</span>
                <input
                  type="date"
                  value={startedAt}
                  aria-invalid={hasDateOrderError || undefined}
                  aria-describedby={hasDateOrderError ? dateErrorId : undefined}
                  onChange={(e) => {
                    setStartedAt(e.target.value);
                    setClearedStartedAt(e.target.value === '');
                  }}
                  className="tabular-nums h-10 w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                />
              </label>
              {partialStartLabel ? (
                <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)]">
                  <span>Partial: {partialStartLabel}</span>
                  <button
                    type="button"
                    onClick={() => setClearedStartedAt(true)}
                    className="font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <span>Finish Date</span>
                <input
                  type="date"
                  value={completedAt}
                  aria-invalid={hasDateOrderError || undefined}
                  aria-describedby={hasDateOrderError ? dateErrorId : undefined}
                  onChange={(e) => {
                    setCompletedAt(e.target.value);
                    setClearedCompletedAt(e.target.value === '');
                  }}
                  className="tabular-nums h-10 w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                />
              </label>
              {partialEndLabel ? (
                <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)]">
                  <span>Partial: {partialEndLabel}</span>
                  <button
                    type="button"
                    onClick={() => setClearedCompletedAt(true)}
                    className="font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {hasDateOrderError ? (
            <p id={dateErrorId} role="alert" className="text-xs font-medium text-[var(--error-text)]">
              Finish date cannot be earlier than start date.
            </p>
          ) : null}
        </div>

        <label className="block space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
          <span>Notes</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Personal notes about this title..."
            className="w-full rounded-[10px] border border-[var(--border-input)] bg-[var(--bg-canvas)] p-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:border-[var(--border-focus)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          />
        </label>

        {availableCustomLists.length > 0 ? (
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Custom Lists
            </span>
            <div className="flex flex-wrap gap-2">
              {availableCustomLists.map((listName) => {
                const checked = selectedCustomLists.includes(listName);
                return (
                  <label
                    key={listName}
                    className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-crisp ${
                      checked
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                        : 'border-[var(--border-input)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedCustomLists((prev) =>
                          e.target.checked
                            ? [...prev, listName]
                            : prev.filter((item) => item !== listName),
                        )
                      }
                      className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                    />
                    <span>{listName}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
            className="h-4 w-4 accent-[var(--accent-primary)]"
          />
          <span>Private entry (hidden from public list)</span>
        </label>
      </form>
    </BottomSheetOrModal>
  );
}
