import http from "../http";

import {
  createKnowledgeBaseSchema,
  knowledgeSearchHitSchema,
  searchKnowledgeSchema,
  createKnowledgeSourceSchema,
  findKnowledgeBasesParamsSchema,
  findKnowledgeDocumentsParamsSchema,
  findKnowledgeSourcesParamsSchema,
  knowledgeBaseSchema,
  knowledgeDocumentCountsSchema,
  knowledgeDocumentSchema,
  knowledgeSourceSchema,
  paginatedKnowledgeBaseSchema,
  paginatedKnowledgeDocumentSchema,
  paginatedKnowledgeSourceSchema,
  updateKnowledgeBaseSchema,
  updateKnowledgeSourceSchema,
} from "@snipet/shared";
import { knowledgeSourceManifestSchema } from "@snipet/shared/core";
import { z } from "zod";

import type {
  KnowledgeSearchHit,
  CreateKnowledgeBase,
  CreateKnowledgeSource,
  FindKnowledgeBasesParams,
  FindKnowledgeDocumentsParams,
  FindKnowledgeSourcesParams,
  KnowledgeBase,
  KnowledgeDocument,
  KnowledgeDocumentCounts,
  KnowledgeSource,
  Paginated,
  UpdateKnowledgeBase,
  UpdateKnowledgeSource,
} from "@snipet/shared";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";
import type { ServiceDeleteOptions, ServiceGetOptions, ServicePostOptions, ServicePutOptions } from "../http";

const KNOWLEDGE_BASE_URL = "/api/knowledge-bases";
const KNOWLEDGE_SOURCE_URL = "/api/knowledge-sources";

export const knowledgeBaseService = {
  list: (opts: ServiceGetOptions<Paginated<KnowledgeBase>, FindKnowledgeBasesParams> = {}) =>
    http.get({
      url: KNOWLEDGE_BASE_URL,
      schemas: { response: paginatedKnowledgeBaseSchema, searchParams: findKnowledgeBasesParamsSchema },
      ...opts,
    }),

  findById: (id: string, opts: ServiceGetOptions<KnowledgeBase> = {}) =>
    http.get({
      url: `${KNOWLEDGE_BASE_URL}/{id}`,
      params: { id },
      schemas: { response: knowledgeBaseSchema },
      ...opts,
    }),

  create: (body: CreateKnowledgeBase, opts: ServicePostOptions<CreateKnowledgeBase, KnowledgeBase> = {}) =>
    http.post({
      url: KNOWLEDGE_BASE_URL,
      body,
      schemas: { body: createKnowledgeBaseSchema, response: knowledgeBaseSchema },
      ...opts,
    }),

  update: (id: string, body: UpdateKnowledgeBase, opts: ServicePutOptions<UpdateKnowledgeBase, void> = {}) =>
    http.put({
      url: `${KNOWLEDGE_BASE_URL}/{id}`,
      params: { id },
      body,
      schemas: { body: updateKnowledgeBaseSchema },
      ...opts,
    }),

  delete: (id: string, opts: ServiceDeleteOptions<void> = {}) =>
    http.delete({ url: `${KNOWLEDGE_BASE_URL}/{id}`, params: { id }, ...opts }),

  /** Documents per status of every base. */
  documentCounts: (opts: ServiceGetOptions<KnowledgeDocumentCounts> = {}) =>
    http.get({
      url: `${KNOWLEDGE_BASE_URL}/document-counts`,
      schemas: { response: knowledgeDocumentCountsSchema },
      ...opts,
    }),

  listDocuments: (
    id: string,
    opts: ServiceGetOptions<Paginated<KnowledgeDocument>, FindKnowledgeDocumentsParams> = {},
  ) =>
    http.get({
      url: `${KNOWLEDGE_BASE_URL}/{id}/documents`,
      params: { id },
      schemas: { response: paginatedKnowledgeDocumentSchema, searchParams: findKnowledgeDocumentsParamsSchema },
      ...opts,
    }),

  /** Queues the base's failed documents again, or only `documentId`; returns how many. */
  retryFailed: (id: string, documentId?: string, opts: ServicePostOptions<void, { retried: number }> = {}) =>
    http.post({
      url: documentId
        ? `${KNOWLEDGE_BASE_URL}/{id}/documents/{documentId}/retry`
        : `${KNOWLEDGE_BASE_URL}/{id}/documents/retry`,
      params: documentId ? { id, documentId } : { id },
      schemas: { response: z.object({ retried: z.number().int() }) },
      ...opts,
    }),

  /** The chunks the base returns for a query, best first. */
  search: (
    id: string,
    body: z.input<typeof searchKnowledgeSchema>,
    opts: ServicePostOptions<z.input<typeof searchKnowledgeSchema>, KnowledgeSearchHit[]> = {},
  ) =>
    http.post({
      url: `${KNOWLEDGE_BASE_URL}/{id}/search`,
      params: { id },
      body,
      schemas: { body: searchKnowledgeSchema, response: z.array(knowledgeSearchHitSchema) },
      ...opts,
    }),
};

export const knowledgeSourceService = {
  list: (opts: ServiceGetOptions<Paginated<KnowledgeSource>, FindKnowledgeSourcesParams> = {}) =>
    http.get({
      url: KNOWLEDGE_SOURCE_URL,
      schemas: { response: paginatedKnowledgeSourceSchema, searchParams: findKnowledgeSourcesParamsSchema },
      ...opts,
    }),

  /** The drivers a source can use, with their config forms. */
  listManifests: (opts: ServiceGetOptions<KnowledgeSourceManifest[]> = {}) =>
    http.get({
      url: `${KNOWLEDGE_SOURCE_URL}/manifests`,
      schemas: { response: z.array(knowledgeSourceManifestSchema) },
      ...opts,
    }),

  create: (body: CreateKnowledgeSource, opts: ServicePostOptions<CreateKnowledgeSource, KnowledgeSource> = {}) =>
    http.post({
      url: KNOWLEDGE_SOURCE_URL,
      body,
      schemas: { body: createKnowledgeSourceSchema, response: knowledgeSourceSchema },
      ...opts,
    }),

  update: (id: string, body: UpdateKnowledgeSource, opts: ServicePutOptions<UpdateKnowledgeSource, void> = {}) =>
    http.put({
      url: `${KNOWLEDGE_SOURCE_URL}/{id}`,
      params: { id },
      body,
      schemas: { body: updateKnowledgeSourceSchema },
      ...opts,
    }),

  delete: (id: string, opts: ServiceDeleteOptions<void> = {}) =>
    http.delete({ url: `${KNOWLEDGE_SOURCE_URL}/{id}`, params: { id }, ...opts }),

  /** Asks for a sync; returns the source with `syncRequestedAt` set, and the worker runs it within seconds. */
  sync: (id: string, opts: ServicePostOptions<void, KnowledgeSource> = {}) =>
    http.post({
      url: `${KNOWLEDGE_SOURCE_URL}/{id}/sync`,
      params: { id },
      schemas: { response: knowledgeSourceSchema },
      ...opts,
    }),

  /** Adds a file to an upload source; it's indexed in the background. */
  upload: (id: string, file: File, opts: ServicePostOptions<FormData, KnowledgeDocument> = {}) => {
    const body = new FormData();
    body.append("file", file);
    return http.post({
      url: `${KNOWLEDGE_SOURCE_URL}/{id}/documents`,
      params: { id },
      body,
      schemas: { response: knowledgeDocumentSchema },
      ...opts,
    });
  },

  deleteDocument: (id: string, documentId: string, opts: ServiceDeleteOptions<void> = {}) =>
    http.delete({ url: `${KNOWLEDGE_SOURCE_URL}/{id}/documents/{documentId}`, params: { id, documentId }, ...opts }),
};
