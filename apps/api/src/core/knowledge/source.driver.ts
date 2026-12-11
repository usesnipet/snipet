import type { BaseDriver } from "#src/core/manifest/driver.js";
import type { HealthCheckDriver } from "#src/core/manifest/health-check.js";

/** A document as its source lists it. */
export interface SourceItem {
  /** The document's id within the source (S3 key, Drive file id, ...). */
  externalId: string;
  /** ETag, revision id or last-edited time; a new value means reindex. */
  version: string;
  title: string;
  url?: string;
  mimeType?: string;
  size?: number;
}

export interface SourceList {
  items: SourceItem[];
  /** The next page while `cursor` is not null. */
  cursor: string | null;
}

/** The bytes of one document. */
export interface SourceFile {
  body: Buffer;
  mimeType: string | null;
}

/** Where a knowledge base's documents come from: lists them and hands out bytes. */
export interface KnowledgeSourceDriver<Config = unknown> extends BaseDriver<Config> {
  /**
   * One page of everything the source has, from the start when `cursor` is
   * null. Left out by a source whose documents arrive another way (uploads):
   * it is never synced, since an empty listing would delete them all.
   */
  list?(config: Config, cursor: string | null): Promise<SourceList>;
  fetch(config: Config, externalId: string): Promise<SourceFile>;
}

export type KnowledgeSourceDrivers = {
  source: KnowledgeSourceDriver;
  healthCheck: HealthCheckDriver;
};
