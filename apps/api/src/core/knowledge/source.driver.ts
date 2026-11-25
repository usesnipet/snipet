import type { BaseDriver } from "#src/core/manifest/driver.js";
import type { HealthCheckDriver } from "#src/core/manifest/health-check.js";

/** A document as its source lists it. */
export interface SourceChange {
  /** The document's id within the source (S3 key, Drive file id, ...). */
  externalId: string;
  /** ETag, revision id or last-edited time; a new value means reindex. */
  version: string;
  title: string;
  url?: string;
  mimeType?: string;
  /** Gone from the source: its points and row are removed. */
  deleted?: boolean;
}

export interface SourceChanges {
  items: SourceChange[];
  /** Where to resume: the next page while `hasMore`, else where the next sync starts (null lists everything). */
  cursor: string | null;
  hasMore: boolean;
}

/** The bytes of one document. */
export interface SourceFile {
  body: Buffer;
  mimeType: string | null;
}

/** Where a knowledge base's documents come from: lists what changed and hands out bytes. */
export interface KnowledgeSourceDriver<Config = unknown> extends BaseDriver<Config> {
  /**
   * True when `changes` lists every document on each sync instead of a feed of
   * changes (S3): a document missing from a complete listing is deleted, and
   * the cursor only pages within one sync.
   */
  readonly listsEverything: boolean;
  /** Changes since cursor; a null cursor lists everything. */
  changes(config: Config, cursor: string | null): Promise<SourceChanges>;
  fetch(config: Config, externalId: string): Promise<SourceFile>;
}

export type KnowledgeSourceDrivers = {
  source: KnowledgeSourceDriver;
  healthCheck: HealthCheckDriver;
};
