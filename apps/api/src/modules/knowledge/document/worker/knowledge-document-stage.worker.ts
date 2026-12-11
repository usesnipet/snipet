import { AppContext } from "#src/common/context/app-context.js";
import { poll } from "#src/common/worker/poll.js";
import { env } from "#src/env.js";
import { numericTransformer } from "#src/infra/database/numeric-transformer.js";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { UnreadableDocumentError } from "../ingestion/document.extractor.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import type { Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Tries per document and stage before it is marked failed. */
export const MAX_ATTEMPTS = 3;

/** Longest error message kept on a document. */
const MAX_ERROR_LENGTH = 1000;

/** Thrown by a stage between two steps once the worker is stopping: the document is queued again, no try spent. */
export class StageInterrupted extends Error {}

/**
 * One stage of a document's indexing. `concurrency` loops each claim the
 * oldest document waiting in `queuedStatus` (SKIP LOCKED), hold it in
 * `workingStatus` and process it, so a slow file never holds the others up.
 * A failure goes back to `queuedStatus` until MAX_ATTEMPTS, or straight to
 * failed when retrying can't help. On shutdown each loop finishes the
 * document in progress, or queues it again when the stage stops early.
 */
export abstract class KnowledgeDocumentStageWorker
  extends BaseService<AppContext>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  protected abstract readonly logger: Logger;
  /** Where a document waits for this stage, and goes back to for a retry. */
  protected abstract readonly queuedStatus: KnowledgeDocumentStatus;
  /** What a document is while this stage works on it. */
  protected abstract readonly workingStatus: KnowledgeDocumentStatus;
  /** Documents this stage works on at once. */
  protected abstract readonly concurrency: number;

  protected readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];

  /** Does the stage's work on a claimed document and moves it to the next status; throws to retry or fail it. */
  protected abstract process(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void>;

  async onApplicationBootstrap(): Promise<void> {
    // Claims documents of every tenant, then processes each in its own tenant.
    const ctx = AppContext.create(`worker:knowledge-${this.workingStatus}`).unscoped();
    await this.resetInterrupted(ctx);
    this.logger.log(`${this.workingStatus} knowledge documents, ${this.concurrency} at a time`);
    this.loops = Array.from({ length: this.concurrency }, () =>
      poll(
        this.stopping.signal,
        env.KNOWLEDGE_POLL_INTERVAL_MS,
        () => this.next(ctx),
        (error) => this.logger.error(`knowledge ${this.workingStatus} round failed: ${String(error)}`),
      ),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.loops);
  }

  // ponytail: assumes one worker; with several, this redoes documents another one is working on. Needs a heartbeat lease then.
  /** Documents a worker that died left in this stage are queued for it again; every stage is idempotent. */
  async resetInterrupted(ctx: AppContext): Promise<void> {
    const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(
      { status: this.workingStatus },
      { status: this.queuedStatus },
    );
    if (affected)
      this.logger.warn(`${affected} knowledge documents interrupted while ${this.workingStatus} queued again`);
  }

  /** Claims and processes one document; false when none was waiting. */
  async next(ctx: AppContext): Promise<boolean> {
    const document = await this.claim(ctx);
    if (!document) return false;
    await this.run(ctx.withTenant(document.tenantId), document);
    return true;
  }

  /**
   * Moves the oldest document waiting for this stage, of a base that isn't
   * paused, to the working status and returns it; other loops skip it.
   */
  async claim(ctx: AppContext): Promise<KnowledgeDocumentEntity | null> {
    const result: unknown = await (ctx.tx ?? this.manager).query(
      `WITH picked AS (
         SELECT d.id FROM knowledge_documents d
         JOIN knowledge_bases b ON b.id = d."knowledgeBaseId" AND NOT b."indexingPaused"
         WHERE d.status = $1 ORDER BY d."updatedAt" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
       )
       UPDATE knowledge_documents d SET status = $2, "updatedAt" = now()
       FROM picked WHERE d.id = picked.id RETURNING d.*`,
      [this.queuedStatus, this.workingStatus],
    );
    // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
    const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as { size: unknown }[];
    if (!rows.length) return null;
    // A raw query skips the column transformers: bigint comes back as a string.
    const size = numericTransformer.from(rows[0].size) as number | null;
    return this.repositoryOf(ctx, KnowledgeDocumentEntity).create({ ...rows[0], size });
  }

  /** Processes a claimed document and records a failure; never throws. */
  async run(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    try {
      await this.process(ctx, document);
    } catch (error) {
      if (error instanceof StageInterrupted) {
        await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(this.held(document), {
          status: this.queuedStatus,
        });
        return;
      }
      await this.fail(ctx, document, error);
    }
  }

  /**
   * The document while this stage holds it, to update it through: a sync or
   * delete that changed it meanwhile wins, and it's redone or purged.
   */
  protected held(document: KnowledgeDocumentEntity) {
    return { id: document.id, status: this.workingStatus };
  }

  /** Queues the document again for this stage, or fails it for good, dropping its staged chunks. */
  private async fail(ctx: AppContext, document: KnowledgeDocumentEntity, error: unknown): Promise<void> {
    const attempts = document.attempts + 1;
    const isFinal = error instanceof UnreadableDocumentError || attempts >= MAX_ATTEMPTS;
    const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
    this.logger.warn(`knowledge document ${document.id} (${document.externalId}), try ${attempts}: ${message}`);
    await this.transaction(ctx, async (ctx) => {
      const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(this.held(document), {
        status: isFinal ? KnowledgeDocumentStatus.FAILED : this.queuedStatus,
        attempts,
        error: message,
      });
      if (affected && isFinal) {
        await this.repositoryOf(ctx, KnowledgeChunkEntity).delete({ documentId: document.id });
      }
    });
  }
}
