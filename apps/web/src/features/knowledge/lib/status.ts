import { KnowledgeDocumentStatus } from "@snipet/shared";

import type { KnowledgeDocumentCounts } from "@snipet/shared";

/** A base's documents in the three groups people care about: ready, on the way, and needing a look. */
export type IndexHealth = { indexed: number; inProgress: number; failed: number; total: number };

/** Deleted documents are on their way out, so they count for nothing. */
export function indexHealthOf(counts: KnowledgeDocumentCounts[string] | undefined): IndexHealth {
  const indexed = counts?.[KnowledgeDocumentStatus.INDEXED] ?? 0;
  const inProgress = [
    KnowledgeDocumentStatus.PENDING,
    KnowledgeDocumentStatus.EXTRACTING,
    KnowledgeDocumentStatus.EXTRACTED,
    KnowledgeDocumentStatus.EMBEDDING,
  ].reduce((sum, status) => sum + (counts?.[status] ?? 0), 0);
  const failed = counts?.[KnowledgeDocumentStatus.FAILED] ?? 0;
  return { indexed, inProgress, failed, total: indexed + inProgress + failed };
}

/** How each status reads in the documents table. */
export const DOCUMENT_STATUS_LABELS: Record<KnowledgeDocumentStatus, string> = {
  [KnowledgeDocumentStatus.PENDING]: "Queued",
  [KnowledgeDocumentStatus.EXTRACTING]: "Reading",
  [KnowledgeDocumentStatus.EXTRACTED]: "Read, queued",
  [KnowledgeDocumentStatus.EMBEDDING]: "Indexing",
  [KnowledgeDocumentStatus.INDEXED]: "Ready",
  [KnowledgeDocumentStatus.FAILED]: "Failed",
  [KnowledgeDocumentStatus.DELETED]: "Removing",
};

/** The key of the driver whose source takes files from the browser. */
export const UPLOAD_DRIVER = "upload";
