import { AppContext } from "#src/common/context/app-context.js";
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_STALE_SECS, withHeartbeat } from "#src/common/worker/heartbeat.js";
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

/** The largest file the extraction takes, whatever the plan: the size a document of unknown size counts as. */
const MAX_FILE_BYTES = env.KNOWLEDGE_MAX_FILE_MB * 2 ** 20;

/**
 * Loops of a stage that take documents in a range of file sizes: above
 * `minBytes` first, then smaller ones so the lane never idles, never above
 * `maxBytes` (null: any size).
 */
export interface StageLane {
  minBytes: number;
  maxBytes: number | null;
  loops: number;
}

/** The extraction lanes of KNOWLEDGE_EXTRACT_LANES, each from the previous one's size to its own. */
export function extractLanesOf(lanes: { maxMb: number; loops: number }[]): StageLane[] {
  return lanes.map(({ maxMb, loops }, i) => ({
    minBytes: i ? lanes[i - 1].maxMb * 2 ** 20 : 0,
    maxBytes: maxMb * 2 ** 20,
    loops,
  }));
}

/** Thrown by a stage between two steps once the worker is stopping: the document is queued again, no try spent. */
export class StageInterrupted extends Error {}

/**
 * One stage of a document's indexing. Each lane's loops claim documents
 * waiting in `queuedStatus` (SKIP LOCKED), hold them in `workingStatus` and
 * process them, so a slow file never holds the others up. Claims are fair
 * between tenants: the one with the fewest documents in the stage goes
 * first, then the oldest document, so a tenant alone uses every loop and one
 * that arrives gets the next free one. KNOWLEDGE_TENANT_CONCURRENCY caps a
 * tenant across workers. Lanes bound the memory a stage holding files may
 * use: a loop never takes a file larger than its lane's, and a large file
 * never waits behind a stream of small ones, its lane being its own.
 * A failure goes back to `queuedStatus` until MAX_ATTEMPTS, or straight to
 * failed when retrying can't help. On shutdown each loop finishes the
 * document in progress, or queues it again when the stage stops early. A held
 * document beats; one whose beats stopped, its worker dead, is queued again.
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
  /** This stage's loops, by the file sizes they take. */
  protected abstract readonly lanes: StageLane[];

  protected readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];

  /** Does the stage's work on a claimed document and moves it to the next status; throws to retry or fail it. */
  protected abstract process(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void>;

  onApplicationBootstrap(): void {
    // Claims documents of every tenant, then processes each in its own tenant.
    const ctx = AppContext.create(`worker:knowledge-${this.workingStatus}`).unscoped();
    const lanes = this.lanes.map(
      ({ maxBytes, loops }) => `${loops} up to ${maxBytes === null ? "any size" : `${maxBytes / 2 ** 20} MB`}`,
    );
    this.logger.log(`${this.workingStatus} knowledge documents: ${lanes.join(", ")}`);
    this.loops = this.lanes.flatMap((lane) =>
      Array.from({ length: lane.loops }, () =>
        poll(
          this.stopping.signal,
          env.KNOWLEDGE_POLL_INTERVAL_MS,
          () => this.next(ctx, lane),
          (error) => this.logger.error(`knowledge ${this.workingStatus} round failed: ${String(error)}`),
        ),
      ),
    );
    this.loops.push(
      poll(
        this.stopping.signal,
        HEARTBEAT_INTERVAL_MS,
        async () => (await this.resetInterrupted(ctx), false),
        (error) => this.logger.error(`knowledge ${this.workingStatus} recovery failed: ${String(error)}`),
      ),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.loops);
  }

  /**
   * Documents a dead worker left in this stage, their beats stopped, are
   * queued for it again; every stage is idempotent. Those of live workers,
   * this process' or another's, keep beating and are left alone.
   */
  async resetInterrupted(ctx: AppContext): Promise<void> {
    const result: unknown = await this.query(
      ctx,
      `UPDATE knowledge_documents SET status = $2, "updatedAt" = now()
       WHERE status = $1 AND ("heartbeatAt" IS NULL OR "heartbeatAt" < now() - make_interval(secs => $3))`,
      [this.workingStatus, this.queuedStatus, HEARTBEAT_STALE_SECS],
    );
    // TypeORM returns [rows, affected] for an UPDATE on postgres.
    const affected = Array.isArray(result) ? Number(result[1]) : 0;
    if (affected)
      this.logger.warn(`${affected} knowledge documents interrupted while ${this.workingStatus} queued again`);
  }

  /** Claims and processes one document for a loop of `lane`; false when none was waiting. */
  async next(ctx: AppContext, lane: StageLane): Promise<boolean> {
    const document = await this.claim(ctx, lane);
    if (!document) return false;
    await this.run(ctx.withTenant(document.tenantId), document);
    return true;
  }

  // ponytail: one lock per stage serializes every claim across workers; per-tenant keys if claims ever queue up.
  /**
   * Moves a document waiting for this stage, of a base that isn't paused and
   * no larger than the lane takes, to the working status and returns it;
   * other loops skip it. The lane's own sizes go first, then the tenant with
   * the fewest documents in the stage, then the oldest document; a tenant at
   * its cap is passed over. An unknown or too large size counts as the
   * largest file taken, so the last lane gets it and fails it fast. The
   * claims of a stage take turns under an advisory lock, or two could both
   * see a tenant under its cap.
   */
  async claim(ctx: AppContext, lane: StageLane): Promise<KnowledgeDocumentEntity | null> {
    return this.transaction(ctx, async (ctx) => {
      await this.query(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, [`knowledge-claim:${this.workingStatus}`]);
      const result: unknown = await this.query(
        ctx,
        `WITH running AS (
           SELECT "tenantId", count(*) AS n FROM knowledge_documents WHERE status = $2 GROUP BY "tenantId"
         ), candidates AS (
           SELECT d.id, d."updatedAt", COALESCE(r.n, 0) AS running,
             LEAST(COALESCE(d.size, $6::bigint), $6::bigint) AS "laneSize"
           FROM knowledge_documents d
           JOIN knowledge_bases b ON b.id = d."knowledgeBaseId" AND NOT b."indexingPaused"
           LEFT JOIN running r ON r."tenantId" = d."tenantId"
           WHERE d.status = $1 AND ($3::int IS NULL OR COALESCE(r.n, 0) < $3)
         ), picked AS (
           SELECT d.id FROM knowledge_documents d JOIN candidates c ON c.id = d.id
           WHERE $5::bigint IS NULL OR c."laneSize" <= $5::bigint
           ORDER BY c."laneSize" > $4::bigint DESC, c.running, c."updatedAt"
           LIMIT 1 FOR UPDATE OF d SKIP LOCKED
         )
         UPDATE knowledge_documents d SET status = $2, "updatedAt" = now(), "heartbeatAt" = now()
         FROM picked WHERE d.id = picked.id RETURNING d.*`,
        [
          this.queuedStatus,
          this.workingStatus,
          env.KNOWLEDGE_TENANT_CONCURRENCY ?? null,
          lane.minBytes,
          lane.maxBytes,
          MAX_FILE_BYTES,
        ],
      );
      // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
      const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as { size: unknown }[];
      if (!rows.length) return null;
      // A raw query skips the column transformers: bigint comes back as a string.
      const size = numericTransformer.from(rows[0].size) as number | null;
      return this.repositoryOf(ctx, KnowledgeDocumentEntity).create({ ...rows[0], size });
    });
  }

  /** Processes a claimed document, beating while it does, and records a failure; never throws. */
  async run(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    try {
      await withHeartbeat(
        () => this.beat(ctx, document),
        () => this.process(ctx, document),
        (error) => this.logger.warn(`knowledge document ${document.id} heartbeat failed: ${String(error)}`),
      );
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

  /** Marks the document as still held; updatedAt is left alone, it orders the queue. */
  private async beat(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    await this.query(ctx, `UPDATE knowledge_documents SET "heartbeatAt" = now() WHERE id = $1 AND status = $2`, [
      document.id,
      this.workingStatus,
    ]);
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
