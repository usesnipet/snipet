import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { poll } from "#src/common/worker/poll.js";
import { KnowledgeSourceDriverRegistry } from "#src/core/knowledge/source.registry.js";
import { env } from "#src/env.js";
import { numericTransformer } from "#src/infra/database/numeric-transformer.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager, In } from "typeorm";

import { LlmConnectionService } from "../../../llm-connection/llm-connection.service.js";
import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { KnowledgeVectorStore } from "../../vector/knowledge-vector.store.js";
import { extractChunks, UnreadableDocumentError } from "../ingestion/document.extractor.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Tries per document before it is marked failed. */
export const MAX_ATTEMPTS = 3;

/** Longest error message kept on a document. */
const MAX_ERROR_LENGTH = 1000;

/** Deleted documents purged per round. */
const PURGE_BATCH = 50;

/** Chunks embedded between two progress updates of a document. */
export const PROGRESS_BATCH = 64;

/** The text embedded for a chunk: its document's title and heading give it context it lacks on its own. */
export function indexedTextOf(title: string, heading: string | null, content: string): string {
  return `${heading ? `${title} > ${heading}` : title}\n\n${content}`;
}

/**
 * Indexes knowledge documents: turns pending ones into points in their base's
 * Qdrant collection, and removes the points of deleted ones.
 * KNOWLEDGE_CONCURRENCY loops each claim one document at a time (SKIP LOCKED),
 * so a slow file never holds the others up; another loop purges. On shutdown
 * each finishes the document in progress.
 */
@Injectable()
export class KnowledgeDocumentIndexWorker
  extends BaseService<AppContext>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KnowledgeDocumentIndexWorker.name);
  private readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
    private readonly knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
    private readonly quotaService: QuotaService,
  ) {
    super(manager);
  }

  async onApplicationBootstrap(): Promise<void> {
    // Claims documents of every tenant, then indexes each in its own tenant.
    const ctx = AppContext.create("worker:knowledge-index").unscoped();
    await this.resetInterrupted(ctx);
    this.logger.log(`indexing knowledge documents, ${env.KNOWLEDGE_CONCURRENCY} at a time`);
    const loop = (name: string, round: () => Promise<boolean>) =>
      poll(this.stopping.signal, env.KNOWLEDGE_POLL_INTERVAL_MS, round, (error) =>
        this.logger.error(`knowledge ${name} round failed: ${String(error)}`),
      );
    this.loops = [
      ...Array.from({ length: env.KNOWLEDGE_CONCURRENCY }, () => loop("index", () => this.indexNext(ctx))),
      loop("purge", async () => (await this.purgeDeleted(ctx, PURGE_BATCH)) === PURGE_BATCH),
    ];
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.loops);
  }

  /** Daily: points whose base or source was deleted while Qdrant failed. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanOrphans(): Promise<void> {
    await this.removeOrphans(AppContext.create("cron:knowledge-orphans").unscoped()).catch((error: unknown) => {
      this.logger.error(`knowledge orphan cleanup failed: ${String(error)}`);
    });
  }

  // ponytail: assumes one worker; with several, this redoes documents another one is indexing. Needs a heartbeat lease then.
  /** Documents left processing by a worker that died go back to pending; the reindex is idempotent. */
  async resetInterrupted(ctx: AppContext): Promise<void> {
    const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(
      { status: KnowledgeDocumentStatus.PROCESSING },
      { status: KnowledgeDocumentStatus.PENDING },
    );
    if (affected) this.logger.warn(`${affected} knowledge documents interrupted by a restart put back to pending`);
  }

  /** Claims and indexes one pending document; false when there was none. */
  async indexNext(ctx: AppContext): Promise<boolean> {
    const document = await this.claim(ctx);
    if (!document) return false;
    await this.index(ctx.withTenant(document.tenantId), document);
    return true;
  }

  /**
   * Marks the oldest pending document of a base that isn't paused as
   * processing and returns it; other workers skip it.
   */
  async claim(ctx: AppContext): Promise<KnowledgeDocumentEntity | null> {
    const result: unknown = await (ctx.tx ?? this.manager).query(
      `WITH picked AS (
         SELECT d.id FROM knowledge_documents d
         JOIN knowledge_bases b ON b.id = d."knowledgeBaseId" AND NOT b."indexingPaused"
         WHERE d.status = $1 ORDER BY d."updatedAt" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
       )
       UPDATE knowledge_documents d SET status = $2, "updatedAt" = now(), "chunksTotal" = NULL, "chunksEmbedded" = 0
       FROM picked WHERE d.id = picked.id RETURNING d.*`,
      [KnowledgeDocumentStatus.PENDING, KnowledgeDocumentStatus.PROCESSING],
    );
    // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
    const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as { size: unknown }[];
    if (!rows.length) return null;
    // A raw query skips the column transformers: bigint comes back as a string.
    const size = numericTransformer.from(rows[0].size) as number | null;
    return this.repositoryOf(ctx, KnowledgeDocumentEntity).create({ ...rows[0], size });
  }

  /**
   * Removes up to `limit` deleted documents: their points, then their rows.
   * Locked until done, so a failed Qdrant call leaves them to the next round.
   */
  async purgeDeleted(ctx: AppContext, limit: number): Promise<number> {
    return this.transaction(ctx, async (ctx) => {
      const documents = await this.repositoryOf(ctx, KnowledgeDocumentEntity)
        .createQueryBuilder("document")
        .innerJoinAndSelect("document.knowledgeBase", "knowledgeBase")
        .where("document.status = :status", { status: KnowledgeDocumentStatus.DELETED })
        .orderBy("document.updatedAt")
        .limit(limit)
        .setLock("pessimistic_write")
        .setOnLocked("skip_locked")
        .getMany();
      for (const document of documents) {
        await this.knowledgeVectorStore.deleteDocument(ctx, document.knowledgeBase!, document.id);
      }
      if (documents.length) await this.repositoryOf(ctx, KnowledgeDocumentEntity).delete(documents.map((d) => d.id));
      return documents.length;
    });
  }

  /**
   * Removes points Postgres no longer knows: of bases or sources deleted
   * while Qdrant failed, and of a base left in a collection of another size.
   * Returns how many bases and sources were cleaned.
   */
  async removeOrphans(ctx: AppContext): Promise<number> {
    let cleaned = 0;
    for (const dimensions of await this.knowledgeVectorStore.collectionSizes(ctx)) {
      const ids = await this.knowledgeVectorStore.knowledgeBaseIdsIn(ctx, dimensions);
      if (!ids.length) continue;
      const knowledgeBases = await this.repositoryOf(ctx, KnowledgeBaseEntity).find({
        select: { id: true, dimensions: true },
        where: { id: In(ids), dimensions },
      });
      const kept = new Set(knowledgeBases.map((kb) => kb.id));
      for (const id of ids.filter((id) => !kept.has(id))) {
        await this.knowledgeVectorStore.deleteKnowledgeBase(ctx, { id, dimensions });
        cleaned++;
      }
      for (const knowledgeBase of knowledgeBases) {
        const sourceIds = await this.knowledgeVectorStore.sourceIdsOf(ctx, knowledgeBase);
        const sources = await this.repositoryOf(ctx, KnowledgeSourceEntity).find({
          select: { id: true },
          where: { id: In(sourceIds), knowledgeBaseId: knowledgeBase.id },
        });
        const keptSources = new Set(sources.map((source) => source.id));
        for (const sourceId of sourceIds.filter((id) => !keptSources.has(id))) {
          await this.knowledgeVectorStore.deleteSource(ctx, knowledgeBase, sourceId);
          cleaned++;
        }
      }
    }
    if (cleaned) this.logger.warn(`removed the points of ${cleaned} deleted knowledge bases and sources`);
    return cleaned;
  }

  /**
   * Fetches, parses, chunks and embeds a claimed document, then stores its
   * points. Never throws: a failure goes back to pending until MAX_ATTEMPTS,
   * or straight to failed when retrying can't help.
   */
  async index(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    const repo = this.repositoryOf(ctx, KnowledgeDocumentEntity);
    const processing = { id: document.id, status: KnowledgeDocumentStatus.PROCESSING };
    try {
      const mimeType = await this.indexPoints(ctx, document);
      // Only while still processing: a sync or delete that changed it meanwhile wins, and it's redone or purged.
      await repo.update(processing, {
        status: KnowledgeDocumentStatus.INDEXED,
        mimeType,
        error: null,
        attempts: 0,
        indexedAt: new Date(),
      });
    } catch (error) {
      const attempts = document.attempts + 1;
      const isFinal = error instanceof UnreadableDocumentError || attempts >= MAX_ATTEMPTS;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
      this.logger.warn(`knowledge document ${document.id} (${document.externalId}), try ${attempts}: ${message}`);
      await repo.update(processing, {
        status: isFinal ? KnowledgeDocumentStatus.FAILED : KnowledgeDocumentStatus.PENDING,
        attempts,
        error: message,
      });
    }
  }

  /**
   * The texts' vectors, PROGRESS_BATCH at a time, recording on the document
   * how many are done after each batch. The points are stored only once all
   * are embedded, so a search never sees half a new version.
   */
  private async embedWithProgress(
    ctx: AppContext,
    knowledgeBase: KnowledgeBaseEntity,
    document: KnowledgeDocumentEntity,
    texts: string[],
  ): Promise<number[][]> {
    const repo = this.repositoryOf(ctx, KnowledgeDocumentEntity);
    const processing = { id: document.id, status: KnowledgeDocumentStatus.PROCESSING };
    await repo.update(processing, { chunksTotal: texts.length, chunksEmbedded: 0 });
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += PROGRESS_BATCH) {
      const response = await this.llmConnectionService.embed(
        ctx,
        { connectionId: knowledgeBase.llmConnectionId, model: knowledgeBase.embeddingModel },
        texts.slice(start, start + PROGRESS_BATCH),
        { dimensions: knowledgeBase.embeddingDimensions ?? undefined, purpose: "document" },
      );
      vectors.push(...response.vectors);
      await repo.update(processing, { chunksEmbedded: vectors.length });
    }
    return vectors;
  }

  /** The document's points, replaced; returns the MIME type the source gave. */
  private async indexPoints(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<string | null> {
    const knowledgeBase = await this.repositoryOf(ctx, KnowledgeBaseEntity).findOneByOrFail({
      id: document.knowledgeBaseId,
    });
    const source = await this.repositoryOf(ctx, KnowledgeSourceEntity).findOneByOrFail({ id: document.sourceId });
    const { fileSizeMb } = await this.quotaService.limitsOf(ctx);
    const maxMb = Math.min(env.KNOWLEDGE_MAX_FILE_MB, fileSizeMb ?? Infinity);
    const tooLarge = new UnreadableDocumentError(`file is larger than ${maxMb} MB`);
    // The listed size spares the download; the fetched one still counts, for sources that list none.
    if ((document.size ?? 0) > maxMb * 1024 * 1024) throw tooLarge;
    const driver = this.knowledgeSourceDriverRegistry.get("source", source.driver);
    const file = await driver.fetch(driver.validateOptions(source.config), document.externalId);
    if (file.body.length > maxMb * 1024 * 1024) throw tooLarge;
    const mimeType = file.mimeType ?? document.mimeType;
    const chunks = await extractChunks(file.body, mimeType, document.externalId);
    const indexedTexts = chunks.map((chunk) => indexedTextOf(document.title, chunk.heading, chunk.content));
    const vectors = await this.embedWithProgress(ctx, knowledgeBase, document, indexedTexts);
    const wrongSize = vectors.find((vector) => vector.length !== knowledgeBase.dimensions);
    if (wrongSize) {
      throw new Error(`the model returned ${wrongSize.length} dimensions, the base has ${knowledgeBase.dimensions}`);
    }
    const embedded = chunks.map((chunk, i) => ({ ...chunk, indexedText: indexedTexts[i], vector: vectors[i] }));
    await this.knowledgeVectorStore.upsertDocument(ctx, knowledgeBase, document, embedded);
    return mimeType;
  }
}
