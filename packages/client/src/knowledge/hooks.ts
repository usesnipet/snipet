import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KnowledgeDocumentStatus, KnowledgeSourceStatus } from "@snipet/shared";

import { knowledgeBaseService, knowledgeDocumentService, knowledgeSourceService } from "./service";

import type {
  CreateKnowledgeBase,
  CreateKnowledgeSource,
  FindKnowledgeBasesParams,
  FindKnowledgeDocumentsParams,
  KnowledgeBase,
  KnowledgeDocument,
  KnowledgeDocumentCounts,
  KnowledgeSearchHit,
  KnowledgeSource,
  Paginated,
  UpdateKnowledgeBase,
  UpdateKnowledgeSource,
} from "@snipet/shared";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

/** Everything knowledge is cached under this key, so a change anywhere refetches the counts and lists. */
const BASE_QUERY_KEY = "knowledge";

/** How often to refetch while documents are being indexed or a source waits for its first sync. */
const POLL_MS = 3000;

/** The statuses of a document still on its way to indexed. */
const IN_PROGRESS_STATUSES = new Set([
  KnowledgeDocumentStatus.PENDING,
  KnowledgeDocumentStatus.EXTRACTING,
  KnowledgeDocumentStatus.EXTRACTED,
  KnowledgeDocumentStatus.EMBEDDING,
]);

const isInProgress = (status: KnowledgeDocumentStatus) => IN_PROGRESS_STATUSES.has(status);

/** The source waits for the worker or is being synced. */
export const isSyncInProgress = (status: KnowledgeSourceStatus) =>
  status === KnowledgeSourceStatus.PENDING || status === KnowledgeSourceStatus.SYNCING;

export const useListKnowledgeBases = (
  searchParams?: FindKnowledgeBasesParams,
): UseQueryResult<Paginated<KnowledgeBase>, Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "bases", searchParams],
    queryFn: () => knowledgeBaseService.list({ searchParams }),
  });

export const useKnowledgeBase = (id: string | undefined): UseQueryResult<KnowledgeBase, Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "bases", id],
    queryFn: () => knowledgeBaseService.findById(id!),
    enabled: !!id,
  });

/** The base's hits for `query`; nothing is sent while it is empty. */
export const useSearchKnowledgeBase = (
  id: string,
  query: string,
  limit?: number,
): UseQueryResult<KnowledgeSearchHit[], Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "search", id, query, limit],
    queryFn: () => knowledgeBaseService.search(id, { query, limit }),
    enabled: !!query.trim(),
    staleTime: 30_000,
  });

/** Polls while any base has documents waiting or being indexed. */
export const useKnowledgeDocumentCounts = (): UseQueryResult<KnowledgeDocumentCounts, Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "document-counts"],
    queryFn: () => knowledgeDocumentService.counts(),
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((counts) =>
        Object.entries(counts).some(([status, count]) => count && isInProgress(status as KnowledgeDocumentStatus)),
      )
        ? POLL_MS
        : false,
  });

/** Polls while a document on the page is waiting or being indexed. */
export const useListKnowledgeDocuments = (
  knowledgeBaseId: string,
  searchParams?: FindKnowledgeDocumentsParams,
): UseQueryResult<Paginated<KnowledgeDocument>, Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "bases", knowledgeBaseId, "documents", searchParams],
    queryFn: () => knowledgeDocumentService.list(knowledgeBaseId, { searchParams }),
    refetchInterval: (query) => (query.state.data?.data.some((doc) => isInProgress(doc.status)) ? POLL_MS : false),
  });

/** A base's sources; polls while an enabled one is pending or syncing. */
export const useListKnowledgeSources = (knowledgeBaseId: string): UseQueryResult<Paginated<KnowledgeSource>, Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "sources", knowledgeBaseId],
    queryFn: () => knowledgeSourceService.list({ searchParams: { knowledgeBaseId, take: 100, skip: 0 } }),
    refetchInterval: (query) =>
      query.state.data?.data.some((source) => source.enabled && isSyncInProgress(source.status)) ? POLL_MS : false,
  });

export const useKnowledgeSourceManifests = (): UseQueryResult<KnowledgeSourceManifest[], Error> =>
  useQuery({
    queryKey: [BASE_QUERY_KEY, "manifests"],
    queryFn: () => knowledgeSourceService.listManifests(),
    staleTime: Infinity,
  });

/** Invalidates every knowledge query: bases, sources, documents and counts move together. */
const useInvalidateKnowledge = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [BASE_QUERY_KEY] });
};

export const useCreateKnowledgeBase = (): UseMutationResult<KnowledgeBase, Error, CreateKnowledgeBase> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (data) => knowledgeBaseService.create(data),
    meta: { successMessage: "Knowledge base created", errorMessage: "Failed to create knowledge base" },
    onSuccess: invalidate,
  });
};

export const useUpdateKnowledgeBase = (): UseMutationResult<void, Error, { id: string; data: UpdateKnowledgeBase }> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ id, data }) => knowledgeBaseService.update(id, data),
    meta: { successMessage: "Knowledge base updated", errorMessage: "Failed to update knowledge base" },
    onSuccess: invalidate,
  });
};

/** Pauses or resumes the indexing of a base's documents; one already indexing finishes. */
export const useSetKnowledgeBaseIndexingPaused = (): UseMutationResult<
  void,
  Error,
  { id: string; indexingPaused: boolean }
> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ id, indexingPaused }) => knowledgeBaseService.update(id, { indexingPaused }),
    meta: { errorMessage: "Failed to change the indexing" },
    onSuccess: invalidate,
  });
};

export const useDeleteKnowledgeBase = (): UseMutationResult<void, Error, string> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (id) => knowledgeBaseService.delete(id),
    meta: { successMessage: "Knowledge base deleted", errorMessage: "Failed to delete knowledge base" },
    onSuccess: invalidate,
  });
};

export const useCreateKnowledgeSource = (): UseMutationResult<KnowledgeSource, Error, CreateKnowledgeSource> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (data) => knowledgeSourceService.create(data),
    meta: { successMessage: "Source connected", errorMessage: "Failed to connect source" },
    onSuccess: invalidate,
  });
};

export const useUpdateKnowledgeSource = (): UseMutationResult<
  void,
  Error,
  { id: string; data: UpdateKnowledgeSource }
> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ id, data }) => knowledgeSourceService.update(id, data),
    meta: { successMessage: "Source updated", errorMessage: "Failed to update source" },
    onSuccess: invalidate,
  });
};

export const useDeleteKnowledgeSource = (): UseMutationResult<void, Error, string> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (id) => knowledgeSourceService.delete(id),
    meta: { successMessage: "Source removed", errorMessage: "Failed to remove source" },
    onSuccess: invalidate,
  });
};

/** Resolves once the sync is asked for; the sources list polls until the worker has run it. */
export const useSyncKnowledgeSource = (): UseMutationResult<KnowledgeSource, Error, string> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (id) => knowledgeSourceService.sync(id),
    meta: { errorMessage: "Failed to sync source" },
    onSuccess: invalidate,
  });
};

export const useUploadKnowledgeFile = (): UseMutationResult<
  KnowledgeDocument,
  Error,
  { sourceId: string; file: File }
> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ sourceId, file }) => knowledgeSourceService.upload(sourceId, file),
    meta: { errorMessage: "Failed to upload file" },
    onSuccess: invalidate,
  });
};

export const useDeleteKnowledgeDocument = (): UseMutationResult<
  void,
  Error,
  { sourceId: string; documentId: string }
> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ sourceId, documentId }) => knowledgeSourceService.deleteDocument(sourceId, documentId),
    meta: { successMessage: "Document removed", errorMessage: "Failed to remove document" },
    onSuccess: invalidate,
  });
};

/** Queues a base's failed documents again, or only `documentId`. */
export const useRetryKnowledgeDocuments = (): UseMutationResult<
  { retried: number },
  Error,
  { knowledgeBaseId: string; documentId?: string }
> => {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ knowledgeBaseId, documentId }) => knowledgeDocumentService.retryFailed(knowledgeBaseId, documentId),
    meta: { successMessage: "Queued for indexing", errorMessage: "Failed to retry" },
    onSuccess: invalidate,
  });
};
