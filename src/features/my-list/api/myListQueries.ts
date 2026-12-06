import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { anilistRequest } from '@/shared/api/graphqlClient';
import { MEDIA_SUMMARY_FIELDS } from '@/shared/api/mediaFragments';
import type {
  MediaDetail,
  MediaListCollection,
  MediaListEntry,
  MediaListStatus,
  MediaType,
  SaveMediaListEntryInput,
} from '@/shared/api/types';

const MEDIA_LIST_ENTRY_FIELDS = `
  id
  mediaId
  status
  score
  progress
  progressVolumes
  repeat
  private
  notes
  customLists
  startedAt {
    year
    month
    day
  }
  completedAt {
    year
    month
    day
  }
  updatedAt
  media {
    ${MEDIA_SUMMARY_FIELDS}
  }
`;

export const MEDIA_LIST_COLLECTION_QUERY = `
  query UserMediaListCollection(
    $userId: Int
    $userName: String
    $type: MediaType!
    $chunk: Int
    $perChunk: Int
  ) {
    MediaListCollection(
      userId: $userId
      userName: $userName
      type: $type
      chunk: $chunk
      perChunk: $perChunk
    ) {
      hasNextChunk
      lists {
        name
        isCustomList
        status
        entries {
          ${MEDIA_LIST_ENTRY_FIELDS}
        }
      }
    }
  }
`;

export const SAVE_MEDIA_LIST_ENTRY_MUTATION = `
  mutation SaveListEntry(
    $id: Int
    $mediaId: Int
    $status: MediaListStatus
    $score: Float
    $progress: Int
    $progressVolumes: Int
    $repeat: Int
    $private: Boolean
    $notes: String
    $customLists: [String]
    $startedAt: FuzzyDateInput
    $completedAt: FuzzyDateInput
  ) {
    SaveMediaListEntry(
      id: $id
      mediaId: $mediaId
      status: $status
      score: $score
      progress: $progress
      progressVolumes: $progressVolumes
      repeat: $repeat
      private: $private
      notes: $notes
      customLists: $customLists
      startedAt: $startedAt
      completedAt: $completedAt
    ) {
      ${MEDIA_LIST_ENTRY_FIELDS}
    }
  }
`;

export const DELETE_MEDIA_LIST_ENTRY_MUTATION = `
  mutation DeleteListEntry($id: Int!) {
    DeleteMediaListEntry(id: $id) {
      deleted
    }
  }
`;

interface MediaListCollectionRaw {
  MediaListCollection: MediaListCollection;
}

interface SaveMediaListEntryRaw {
  SaveMediaListEntry: MediaListEntry;
}

interface DeleteMediaListEntryRaw {
  DeleteMediaListEntry: { deleted: boolean };
}

export function myListQueryKey(userId: number | undefined, type: MediaType) {
  return ['my-list', userId ?? 'anon', type] as const;
}

export function publicUserListQueryKey(username: string, type: MediaType) {
  return ['public-user-list', username.toLowerCase(), type] as const;
}

const MAX_COLLECTION_CHUNKS = 20;

function mergeMediaListChunks(chunks: MediaListCollection[]): MediaListCollection {
  if (chunks.length === 1) {
    return chunks[0];
  }

  const groupMap = new Map<
    string,
    {
      group: MediaListCollection['lists'][number];
      seenIds: Set<number>;
    }
  >();

  for (const chunk of chunks) {
    for (const group of chunk.lists) {
      const key = `${group.isCustomList ? 'custom' : (group.status ?? '')}::${group.name}`;
      let bucket = groupMap.get(key);
      if (!bucket) {
        bucket = {
          group: {
            ...group,
            entries: [],
          },
          seenIds: new Set<number>(),
        };
        groupMap.set(key, bucket);
      }

      for (const entry of group.entries) {
        if (!bucket.seenIds.has(entry.id)) {
          bucket.seenIds.add(entry.id);
          bucket.group.entries.push(entry);
        }
      }
    }
  }

  return {
    hasNextChunk: false,
    lists: Array.from(groupMap.values(), (b) => b.group),
  };
}

async function fetchAllMediaListChunks(
  baseVariables: { userId?: number; userName?: string; type: MediaType },
  signal?: AbortSignal,
): Promise<MediaListCollection> {
  const first = await anilistRequest<MediaListCollectionRaw>(
    MEDIA_LIST_COLLECTION_QUERY,
    baseVariables,
    { signal },
  );

  if (!first?.MediaListCollection) {
    return { hasNextChunk: false, lists: [] };
  }

  const chunks: MediaListCollection[] = [first.MediaListCollection];
  let hasNext = first.MediaListCollection.hasNextChunk;
  let nextChunk = 2;

  while (hasNext && nextChunk <= MAX_COLLECTION_CHUNKS) {
    const raw = await anilistRequest<MediaListCollectionRaw>(
      MEDIA_LIST_COLLECTION_QUERY,
      { ...baseVariables, chunk: nextChunk },
      { signal },
    );
    if (!raw?.MediaListCollection) {
      break;
    }
    chunks.push(raw.MediaListCollection);
    hasNext = raw.MediaListCollection.hasNextChunk;
    nextChunk += 1;
  }

  return mergeMediaListChunks(chunks);
}

export function useMyListQuery(userId: number | undefined, type: MediaType) {
  return useQuery({
    queryKey: myListQueryKey(userId, type),
    enabled: Boolean(userId),
    staleTime: 2 * 60 * 1000,
    queryFn: ({ signal }) => fetchAllMediaListChunks({ userId, type }, signal),
  });
}

export function usePublicUserListQuery(
  userName: string | undefined,
  type: MediaType,
  enabled: boolean,
) {
  return useQuery({
    queryKey: publicUserListQueryKey(userName ?? '', type),
    enabled: Boolean(userName && enabled),
    staleTime: 5 * 60 * 1000,
    queryFn: ({ signal }) => fetchAllMediaListChunks({ userName, type }, signal),
  });
}

function patchEntryInCollection(
  collection: MediaListCollection | undefined,
  entryId: number,
  patch: { progress?: number; status?: MediaListStatus | null },
): MediaListCollection | undefined {
  if (!collection) {
    return collection;
  }

  return {
    ...collection,
    lists: collection.lists.map((group) => ({
      ...group,
      entries: group.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              ...(patch.progress !== undefined ? { progress: patch.progress } : {}),
              ...(patch.status !== undefined ? { status: patch.status } : {}),
            }
          : entry,
      ),
    })),
  };
}

function findEntryInCollection(
  collection: MediaListCollection | undefined,
  entryId: number,
): MediaListEntry | undefined {
  if (!collection) {
    return undefined;
  }
  for (const group of collection.lists) {
    const found = group.entries.find((entry) => entry.id === entryId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function removeEntryInCollection(
  collection: MediaListCollection | undefined,
  entryId: number,
): MediaListCollection | undefined {
  if (!collection) {
    return collection;
  }

  return {
    ...collection,
    lists: collection.lists.map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => entry.id !== entryId),
    })),
  };
}

function syncMediaDetailCache(
  queryClient: QueryClient,
  mediaId: number,
  entry: MediaListEntry | null,
): void {
  queryClient.setQueryData<MediaDetail | undefined>(
    ['media', mediaId],
    (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        mediaListEntry: entry
          ? {
              id: entry.id,
              status: entry.status,
              score: entry.score,
              progress: entry.progress,
              progressVolumes: entry.progressVolumes,
              repeat: entry.repeat,
              private: entry.private,
              notes: entry.notes,
              customLists: entry.customLists,
              startedAt: entry.startedAt,
              completedAt: entry.completedAt,
              updatedAt: entry.updatedAt,
            }
          : null,
      };
    },
  );
}

export function useUpdateProgressMutation(userId: number | undefined, type: MediaType) {
  const queryClient = useQueryClient();
  const key = myListQueryKey(userId, type);

  return useMutation({
    mutationFn: async (vars: {
      entryId: number;
      mediaId: number;
      progress: number;
      status?: MediaListStatus;
    }) => {
      const payload: Record<string, unknown> = {
        id: vars.entryId,
        mediaId: vars.mediaId,
        progress: vars.progress,
      };
      if (vars.status !== undefined) {
        payload.status = vars.status;
      }

      const raw = await anilistRequest<SaveMediaListEntryRaw>(
        SAVE_MEDIA_LIST_ENTRY_MUTATION,
        payload,
      );
      return raw.SaveMediaListEntry;
    },
    async onMutate(vars) {
      await queryClient.cancelQueries({ queryKey: key });
      const currentCollection = queryClient.getQueryData<MediaListCollection>(key);
      const prevEntry = findEntryInCollection(currentCollection, vars.entryId);
      queryClient.setQueryData<MediaListCollection | undefined>(key, (old) =>
        patchEntryInCollection(old, vars.entryId, {
          progress: vars.progress,
          ...(vars.status !== undefined ? { status: vars.status } : {}),
        }),
      );
      return {
        entryId: vars.entryId,
        prevProgress: prevEntry?.progress ?? null,
        prevStatus: prevEntry?.status,
      };
    },
    onError(_err, _vars, context) {
      if (context && context.prevProgress !== null) {
        queryClient.setQueryData<MediaListCollection | undefined>(key, (old) =>
          patchEntryInCollection(old, context.entryId, {
            progress: context.prevProgress!,
            ...(context.prevStatus !== undefined ? { status: context.prevStatus } : {}),
          }),
        );
      }
    },
    onSuccess(saved) {
      syncMediaDetailCache(queryClient, saved.mediaId, saved);
      void queryClient.invalidateQueries({ queryKey: ['my-list'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer-deep-stats'] });
      void queryClient.invalidateQueries({ queryKey: ['discover'] });
      void queryClient.invalidateQueries({ queryKey: ['search'] });
    },
  });
}

export function useSaveMediaListEntryMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SaveMediaListEntryInput) => {
      const raw = await anilistRequest<SaveMediaListEntryRaw>(
        SAVE_MEDIA_LIST_ENTRY_MUTATION,
        input as Record<string, unknown>,
      );
      return raw.SaveMediaListEntry;
    },
    onSuccess(saved) {
      syncMediaDetailCache(queryClient, saved.mediaId, saved);
      void queryClient.invalidateQueries({ queryKey: ['my-list'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer-deep-stats'] });
      void queryClient.invalidateQueries({ queryKey: ['discover'] });
      void queryClient.invalidateQueries({ queryKey: ['search'] });
    },
  });
}

export function useDeleteMediaListEntryMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: { id: number; mediaId: number; type: MediaType; userId?: number }) => {
      const raw = await anilistRequest<DeleteMediaListEntryRaw>(
        DELETE_MEDIA_LIST_ENTRY_MUTATION,
        { id: vars.id },
      );
      return raw.DeleteMediaListEntry;
    },
    onSuccess(_res, vars) {
      if (vars.userId) {
        queryClient.setQueryData<MediaListCollection | undefined>(
          myListQueryKey(vars.userId, vars.type),
          (old) => removeEntryInCollection(old, vars.id),
        );
      }
      syncMediaDetailCache(queryClient, vars.mediaId, null);
      void queryClient.invalidateQueries({ queryKey: ['my-list'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer'] });
      void queryClient.invalidateQueries({ queryKey: ['viewer-deep-stats'] });
      void queryClient.invalidateQueries({ queryKey: ['discover'] });
      void queryClient.invalidateQueries({ queryKey: ['search'] });
    },
  });
}
