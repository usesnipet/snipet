import { z } from "zod";

import { jsonObjectSchema } from "../schemas/json.js";

import { paginatedSchema, paginationParamsSchema } from "./pagination.js";

/** A searchable collection of documents, embedded with one model. */
export const knowledgeBaseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  /** The LLM connection whose embedding model indexes and searches the base. */
  llmConnectionId: z.uuid(),
  embeddingModel: z.string(),
  /** The smaller size asked of the model (Matryoshka); null for the model's own. */
  embeddingDimensions: z.number().int().nullable(),
  /** The vectors' size, found by embedding a probe when the base is created. */
  dimensions: z.number().int(),
  /** No new document of the base is indexed while set; one already indexing finishes. Syncs keep running. */
  indexingPaused: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type KnowledgeBase = z.infer<typeof knowledgeBaseSchema>;

export const paginatedKnowledgeBaseSchema = paginatedSchema(knowledgeBaseSchema);

export const createKnowledgeBaseSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(255),
  description: z.string().optional(),
  llmConnectionId: z.uuid("Select a connection"),
  embeddingModel: z.string().min(1, "Select a model").max(255),
  /** Only for models that support a smaller size, such as OpenAI's text-embedding-3; Qdrant takes up to 65536. */
  embeddingDimensions: z.number().int().min(1).max(65_536).optional(),
});
export type CreateKnowledgeBase = z.infer<typeof createKnowledgeBaseSchema>;

/** The embedding model is fixed: changing it means reindexing every document. */
export const updateKnowledgeBaseSchema = createKnowledgeBaseSchema
  .pick({ name: true, description: true })
  .extend({ indexingPaused: z.boolean() })
  .partial();
export type UpdateKnowledgeBase = z.infer<typeof updateKnowledgeBaseSchema>;

export const findKnowledgeBasesParamsSchema = paginationParamsSchema.extend({
  name: z.string().optional(),
});
export type FindKnowledgeBasesParams = z.infer<typeof findKnowledgeBasesParamsSchema>;

/** Where a knowledge base's documents come from: a driver (s3, upload, ...) and its config. */
/**
 * Where a source is in its sync. The API only moves it to pending, and never
 * while it is syncing; the worker takes it from pending to syncing to synced
 * or failed.
 */
export enum KnowledgeSourceStatus {
  PENDING = "pending",
  SYNCING = "syncing",
  SYNCED = "synced",
  FAILED = "failed",
}

export const knowledgeSourceSchema = z.object({
  id: z.uuid(),
  knowledgeBaseId: z.uuid(),
  name: z.string(),
  driver: z.string(),
  config: jsonObjectSchema,
  enabled: z.boolean(),
  status: z.enum(KnowledgeSourceStatus),
  lastSyncedAt: z.coerce.date().nullable(),
  lastSyncedError: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

export const paginatedKnowledgeSourceSchema = paginatedSchema(knowledgeSourceSchema);

export const createKnowledgeSourceSchema = z.object({
  knowledgeBaseId: z.uuid(),
  name: z.string().trim().min(1, "Name is required").max(255),
  /** The key of the source's manifest (s3, upload, ...). */
  driver: z.string().min(1).max(255),
  config: jsonObjectSchema,
  enabled: z.boolean().optional(),
});
export type CreateKnowledgeSource = z.infer<typeof createKnowledgeSourceSchema>;

/** A source keeps its base and driver: its documents are indexed there, under the driver's ids. */
export const updateKnowledgeSourceSchema = createKnowledgeSourceSchema
  .omit({ knowledgeBaseId: true, driver: true })
  .partial();
export type UpdateKnowledgeSource = z.infer<typeof updateKnowledgeSourceSchema>;

export const findKnowledgeSourcesParamsSchema = paginationParamsSchema.extend({
  knowledgeBaseId: z.uuid().optional(),
});
export type FindKnowledgeSourcesParams = z.infer<typeof findKnowledgeSourcesParamsSchema>;

export enum KnowledgeDocumentStatus {
  /** Waiting for the extraction. */
  PENDING = "pending",
  /** Fetched and parsed into chunks. */
  EXTRACTING = "extracting",
  /** Its chunks are staged, waiting for the embedding. */
  EXTRACTED = "extracted",
  /** Its chunks are being embedded and stored. */
  EMBEDDING = "embedding",
  INDEXED = "indexed",
  FAILED = "failed",
  /** Gone from the source; its points are removed, then the document. */
  DELETED = "deleted",
}

/** One document of a source, as indexed. */
export const knowledgeDocumentSchema = z.object({
  id: z.uuid(),
  knowledgeBaseId: z.uuid(),
  sourceId: z.uuid(),
  /** The document's id within the source (S3 key, Drive file id, ...). */
  externalId: z.string(),
  /** ETag, revision or edit time at the source; a new one means reindex. */
  version: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  mimeType: z.string().nullable(),
  status: z.enum(KnowledgeDocumentStatus),
  error: z.string().nullable(),
  attempts: z.number().int(),
  indexedAt: z.coerce.date().nullable(),
  /** Chunks of the last extraction; null until a document is first extracted. */
  chunksTotal: z.number().int().nullable(),
  /** Of chunksTotal, how many are embedded: chunksEmbedded / chunksTotal is the indexing's progress. */
  chunksEmbedded: z.number().int(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>;

export const paginatedKnowledgeDocumentSchema = paginatedSchema(knowledgeDocumentSchema);

export const findKnowledgeDocumentsParamsSchema = paginationParamsSchema.extend({
  sourceId: z.uuid().optional(),
  status: z.enum(KnowledgeDocumentStatus).optional(),
});
export type FindKnowledgeDocumentsParams = z.infer<typeof findKnowledgeDocumentsParamsSchema>;

/** Documents per status, per knowledge base id; a status with none is left out. */
export const knowledgeDocumentCountsSchema = z.record(
  z.string(),
  z.partialRecord(z.enum(KnowledgeDocumentStatus), z.number().int()),
);
export type KnowledgeDocumentCounts = z.infer<typeof knowledgeDocumentCountsSchema>;

export const searchKnowledgeSchema = z.object({
  query: z.string().trim().min(1, "Type a query").max(2000),
  limit: z.number().int().min(1).max(50).default(8),
});
export type SearchKnowledge = z.infer<typeof searchKnowledgeSchema>;

/** A chunk found by a search, best first. */
export const knowledgeSearchHitSchema = z.object({
  knowledgeBaseId: z.uuid(),
  documentId: z.uuid(),
  title: z.string(),
  url: z.string().nullable(),
  heading: z.string().nullable(),
  page: z.number().int().nullable(),
  content: z.string(),
  /** RRF score: only comparable within one search. */
  score: z.number(),
});
export type KnowledgeSearchHit = z.infer<typeof knowledgeSearchHitSchema>;
