import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { setTimeout } from "node:timers/promises";

import { KnowledgeIngestionService } from "../services/knowledge-ingestion.service.js";
import { KnowledgeSyncService } from "../services/knowledge-sync.service.js";

import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Deleted documents purged per round. */
const PURGE_BATCH = 50;

/**
 * How long a document may stay processing before it counts as abandoned.
 * Past the longest indexing expected, so a slow one is rarely redone.
 */
const STUCK_AFTER_MS = 30 * 60_000;

/**
 * Polls for knowledge documents to index or purge, and runs the knowledge
 * crons; only the worker root has it. Rounds run back to back while there is work and every
 * KNOWLEDGE_POLL_INTERVAL_MS otherwise. On shutdown it finishes the round in
 * progress; documents are only claimed as they are processed, so none is left
 * claimed and untouched.
 */
@Injectable()
export class KnowledgeIngestionWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(KnowledgeIngestionWorker.name);
  private readonly stopping = new AbortController();
  private loop?: Promise<void>;

  constructor(
    private readonly knowledgeIngestionService: KnowledgeIngestionService,
    private readonly knowledgeSyncService: KnowledgeSyncService,
  ) {}

  onApplicationBootstrap(): void {
    this.loop = this.run(AppContext.create("worker:knowledge-ingestion"));
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await this.loop;
  }

  private async run(ctx: AppContext): Promise<void> {
    this.logger.log(`indexing knowledge documents, ${env.KNOWLEDGE_CONCURRENCY} at a time`);
    while (!this.stopping.signal.aborted) {
      let hasMore = false;
      try {
        hasMore = await this.tick(ctx);
      } catch (error) {
        // A database or Qdrant outage: wait and retry rather than stop the loop.
        this.logger.error(`knowledge ingestion round failed: ${String(error)}`);
      }
      if (!hasMore) {
        await setTimeout(env.KNOWLEDGE_POLL_INTERVAL_MS, undefined, { signal: this.stopping.signal }).catch(() => {});
      }
    }
  }

  /** Every enabled source; a source another process is syncing is skipped. */
  @Cron("*/15 * * * *")
  async syncSources(): Promise<void> {
    await this.knowledgeSyncService
      .syncAll(AppContext.create("cron:knowledge-sync"))
      .catch((error: unknown) => this.logger.error(`knowledge sync failed: ${String(error)}`));
  }

  /** Daily: points whose base or source was deleted while Qdrant failed. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanOrphans(): Promise<void> {
    await this.knowledgeIngestionService
      .cleanOrphans(AppContext.create("cron:knowledge-orphans"))
      .catch((error: unknown) => {
        this.logger.error(`knowledge orphan cleanup failed: ${String(error)}`);
      });
  }

  /** One round; true when it was full, so more work may be waiting. */
  async tick(ctx: AppContext): Promise<boolean> {
    await this.knowledgeIngestionService.recoverStuck(ctx, STUCK_AFTER_MS);
    const purged = await this.knowledgeIngestionService.purgeDeleted(ctx, PURGE_BATCH);
    const documents = await this.knowledgeIngestionService.claim(ctx, env.KNOWLEDGE_CONCURRENCY);
    await Promise.all(documents.map((document) => this.knowledgeIngestionService.index(ctx, document)));
    return purged === PURGE_BATCH || documents.length === env.KNOWLEDGE_CONCURRENCY;
  }
}
