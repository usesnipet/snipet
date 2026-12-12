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

/** The largest file the extraction takes, whatever the plan: what a document of unknown size reserves. */
const MAX_FILE_BYTES = env.KNOWLEDGE_MAX_FILE_MB * 2 ** 20;

/**
 * The memory a document's extraction reserves: its file times the parser's
 * overhead. Unknown or too large, it counts as the largest file taken, which
 * is all it holds before it fails. The claim query computes the same.
 */
export function reservationOf(size: number | null): number {
  return Math.min(size ?? MAX_FILE_BYTES, MAX_FILE_BYTES) * env.KNOWLEDGE_EXTRACT_MEMORY_FACTOR;
}

/** Thrown by a stage between two steps once the worker is stopping: the document is queued again, no try spent. */
export class StageInterrupted extends Error {}

/**
 * One stage of a document's indexing. `concurrency` loops each claim a
 * document waiting in `queuedStatus` (SKIP LOCKED), hold it in
 * `workingStatus` and process it, so a slow file never holds the others up.
 * Claims are fair between tenants: the one with the fewest documents in the
 * stage goes first, then the oldest document, so a tenant alone uses every
 * loop and one that arrives gets the next free one. KNOWLEDGE_TENANT_CONCURRENCY
 * caps a tenant across workers, and a stage with a `memoryBudget` claims only
 * the documents whose reservation fits what is left of it.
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
  /** Bytes of memory the documents in progress in this process may reserve; null for a stage that holds no file. */
  protected readonly memoryBudget: number | null = null;

  protected readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];
  /** Bytes reserved by the documents in progress in this process, out of memoryBudget. */
  private reservedMemory = 0;

  /** Does the stage's work on a claimed document and moves it to the next status; throws to retry or fail it. */
  protected abstract process(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void>;

  async onApplicationBootstrap(): Promise<void> {
    // Claims documents of every tenant, then processes each in its own tenant.
    const ctx = AppContext.create(`worker:knowledge-${this.workingStatus}`).unscoped();
    await this.resetInterrupted(ctx);
    const budget = this.memoryBudget === null ? "" : `, within ${Math.round(this.memoryBudget / 2 ** 20)} MB`;
    this.logger.log(`${this.workingStatus} knowledge documents, ${this.concurrency} at a time${budget}`);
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

  /** Claims and processes one document, holding its memory reservation meanwhile; false when none could be claimed. */
  async next(ctx: AppContext): Promise<boolean> {
    const document = await this.claim(ctx);
    if (!document) return false;
    try {
      await this.run(ctx.withTenant(document.tenantId), document);
    } finally {
      if (this.memoryBudget !== null) this.reservedMemory -= reservationOf(document.size);
    }
    return true;
  }

  // ponytail: one lock per stage serializes every claim across workers; per-tenant keys if claims ever queue up.
  /**
   * Moves a document waiting for this stage, of a base that isn't paused, to
   * the working status and returns it; other loops skip it. The tenant with
   * the fewest documents in the stage goes first, then the oldest document;
   * a tenant at its cap and, with a budget, a document whose reservation
   * doesn't fit are passed over, unless nothing is reserved: a file larger
   * than the whole budget then runs alone. The claims of a stage take turns
   * under an advisory lock, or two could both see a tenant under its cap.
   */
  async claim(ctx: AppContext): Promise<KnowledgeDocumentEntity | null> {
    return this.transaction(ctx, async (ctx) => {
      await this.query(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, [`knowledge-claim:${this.workingStatus}`]);
      // Read under the lock: the reservations of this process's other loops are already counted.
      const available = this.memoryBudget === null ? null : this.memoryBudget - this.reservedMemory;
      const result: unknown = await this.query(
        ctx,
        `WITH running AS (
           SELECT "tenantId", count(*) AS n FROM knowledge_documents WHERE status = $2 GROUP BY "tenantId"
         ), picked AS (
           SELECT d.id FROM knowledge_documents d
           JOIN knowledge_bases b ON b.id = d."knowledgeBaseId" AND NOT b."indexingPaused"
           LEFT JOIN running r ON r."tenantId" = d."tenantId"
           WHERE d.status = $1
             AND ($3::int IS NULL OR COALESCE(r.n, 0) < $3)
             AND ($4::float8 IS NULL OR $5::bool OR LEAST(COALESCE(d.size, $6::bigint), $6::bigint) * $7::float8 <= $4)
           ORDER BY COALESCE(r.n, 0), d."updatedAt" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
         )
         UPDATE knowledge_documents d SET status = $2, "updatedAt" = now()
         FROM picked WHERE d.id = picked.id RETURNING d.*`,
        [
          this.queuedStatus,
          this.workingStatus,
          env.KNOWLEDGE_TENANT_CONCURRENCY ?? null,
          available,
          this.reservedMemory === 0,
          MAX_FILE_BYTES,
          env.KNOWLEDGE_EXTRACT_MEMORY_FACTOR,
        ],
      );
      // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
      const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as { size: unknown }[];
      if (!rows.length) return null;
      // A raw query skips the column transformers: bigint comes back as a string.
      const size = numericTransformer.from(rows[0].size) as number | null;
      // Reserved before the lock is let go, so the next claim of this process sees it.
      if (this.memoryBudget !== null) this.reservedMemory += reservationOf(size);
      return this.repositoryOf(ctx, KnowledgeDocumentEntity).create({ ...rows[0], size });
    });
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
