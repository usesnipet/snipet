import { Driver } from "#src/core/manifest/driver.js";
import { buffer } from "node:stream/consumers";
import z from "zod";

import type { KnowledgeSourceDriver, SourceChanges, SourceFile } from "#src/core/knowledge/source.driver.js";
import type { Storage } from "#src/infra/storage/storage.js";

/** Where uploaded knowledge files live in the storage. */
export const KNOWLEDGE_STORAGE_PREFIX = "knowledge";

/**
 * Files uploaded through the API, kept in the app's storage under their
 * document's externalId. The upload itself creates the document, so there is
 * no change feed.
 */
export class UploadSourceDriver extends Driver(z.strictObject({})) implements KnowledgeSourceDriver<object> {
  readonly key = "upload";
  readonly listsEverything = false;

  constructor(private readonly storage: Storage) {
    super();
  }

  changes(): Promise<SourceChanges> {
    return Promise.resolve({ items: [], cursor: null, hasMore: false });
  }

  async fetch(_config: object, externalId: string): Promise<SourceFile> {
    const file = await this.storage.get(KNOWLEDGE_STORAGE_PREFIX, externalId);
    if (!file) throw new Error(`uploaded file "${externalId}" not found`);
    return { body: await buffer(file.body), mimeType: file.contentType ?? null };
  }
}
