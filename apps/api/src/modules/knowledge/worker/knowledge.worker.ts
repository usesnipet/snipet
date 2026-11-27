import { AppContext } from "#src/common/context/app-context.js";
import { poll } from "#src/common/worker/poll.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";

import { KnowledgeIngestionService } from "../document/knowledge-ingestion.service.js";

import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Deleted documents purged per round. */
const PURGE_BATCH = 50;

/**
 * How long a document may stay processing before it counts as abandoned.
 * Past the longest indexing expected, so a slow one is rarely redone.
 */
const STUCK_AFTER_MS = 30 * 60_000;

/**
 * Indexes and purges knowledge documents: rounds back to back while there is
 * work and every KNOWLEDGE_POLL_INTERVAL_MS otherwise. On shutdown it finishes
 * the round in progress; documents are only claimed as they are processed, so
 * none is left claimed and untouched.
 */
@Injectable()
export class KnowledgeWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(KnowledgeWorker.name);
  private readonly stopping = new AbortController();
  private loop: Promise<void> | undefined;

  constructor(private readonly knowledgeIngestionService: KnowledgeIngestionService) {}

  onApplicationBootstrap(): void {
    this.logger.log(`indexing knowledge documents, ${env.KNOWLEDGE_CONCURRENCY} at a time`);
    const ctx = AppContext.create("worker:knowledge-ingestion");
    this.loop = poll(
      this.stopping.signal,
      env.KNOWLEDGE_POLL_INTERVAL_MS,
      () => this.tick(ctx),
      (error) => this.logger.error(`knowledge ingestion round failed: ${String(error)}`),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await this.loop;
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
}
