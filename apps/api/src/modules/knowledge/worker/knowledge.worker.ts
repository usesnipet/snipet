import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { setTimeout } from "node:timers/promises";

import { KnowledgeIngestionService } from "../document/knowledge-ingestion.service.js";
import { KnowledgeSyncService } from "../source/knowledge-sync.service.js";

import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Deleted documents purged per round. */
const PURGE_BATCH = 50;

/** Sources synced per round. */
const SYNC_BATCH = 10;

/**
 * How long a document may stay processing before it counts as abandoned.
 * Past the longest indexing expected, so a slow one is rarely redone.
 */
const STUCK_AFTER_MS = 30 * 60_000;

/**
 * The knowledge jobs of the worker root: one loop indexes and purges
 * documents, another syncs the sources that are due. Each loop runs rounds
 * back to back while there is work and every KNOWLEDGE_POLL_INTERVAL_MS
 * otherwise, apart so a long sync never holds the indexing up. On shutdown
 * each finishes the round in progress; documents are only claimed as they are
 * processed, so none is left claimed and untouched.
 */
@Injectable()
export class KnowledgeWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(KnowledgeWorker.name);
  private readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];

  constructor(
    private readonly knowledgeIngestionService: KnowledgeIngestionService,
    private readonly knowledgeSyncService: KnowledgeSyncService,
  ) {}

  onApplicationBootstrap(): void {
    this.logger.log(`indexing knowledge documents, ${env.KNOWLEDGE_CONCURRENCY} at a time`);
    const ingestionCtx = AppContext.create("worker:knowledge-ingestion");
    const syncCtx = AppContext.create("worker:knowledge-sync");
    this.loops = [
      this.poll("knowledge ingestion", () => this.tick(ingestionCtx)),
      this.poll("knowledge sync", () => this.syncTick(syncCtx)),
    ];
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.loops);
  }

  /** Runs `round` until shutdown; it returns true when more work may be waiting. */
  private async poll(name: string, round: () => Promise<boolean>): Promise<void> {
    while (!this.stopping.signal.aborted) {
      let hasMore = false;
      try {
        hasMore = await round();
      } catch (error) {
        // A database or Qdrant outage: wait and retry rather than stop the loop.
        this.logger.error(`${name} round failed: ${String(error)}`);
      }
      if (!hasMore) {
        await setTimeout(env.KNOWLEDGE_POLL_INTERVAL_MS, undefined, { signal: this.stopping.signal }).catch(() => {});
      }
    }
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

  /** One indexing round; true when it was full, so more work may be waiting. */
  async tick(ctx: AppContext): Promise<boolean> {
    await this.knowledgeIngestionService.recoverStuck(ctx, STUCK_AFTER_MS);
    const purged = await this.knowledgeIngestionService.purgeDeleted(ctx, PURGE_BATCH);
    const documents = await this.knowledgeIngestionService.claim(ctx, env.KNOWLEDGE_CONCURRENCY);
    await Promise.all(documents.map((document) => this.knowledgeIngestionService.index(ctx, document)));
    return purged === PURGE_BATCH || documents.length === env.KNOWLEDGE_CONCURRENCY;
  }

  /** One sync round; true when it was full. */
  async syncTick(ctx: AppContext): Promise<boolean> {
    return (await this.knowledgeSyncService.syncDue(ctx, SYNC_BATCH)) === SYNC_BATCH;
  }
}
