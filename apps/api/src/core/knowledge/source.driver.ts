import { DriverRegistry } from "#src/core/manifest/driver.registry.js";

import type { BaseDriver } from "#src/core/manifest/driver.js";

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
  /** Where to resume next time; null lists everything again. */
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
  /** Changes since cursor; a null cursor lists everything. */
  changes(config: Config, cursor: string | null): Promise<SourceChanges>;
  fetch(config: Config, externalId: string): Promise<SourceFile>;
}

export type KnowledgeSourceDrivers = { source: KnowledgeSourceDriver };

/** Knowledge source drivers by key; a named subclass so Nest can inject it by class. */
export class KnowledgeSourceDriverRegistry extends DriverRegistry<KnowledgeSourceDrivers> {}
