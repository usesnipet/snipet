import { AppContext } from "#src/common/context/app-context.js";
import { poll } from "#src/common/worker/poll.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager, In } from "typeorm";

import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { KnowledgeVectorStore } from "../../vector/knowledge-vector.store.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

/** Deleted documents purged per round. */
const PURGE_BATCH = 50;

/**
 * Removes what indexing leaves behind: the points and rows of deleted
 * documents, in a loop, and daily the points Postgres no longer knows.
 */
@Injectable()
export class KnowledgeDocumentCleanupWorker
  extends BaseService<AppContext>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KnowledgeDocumentCleanupWorker.name);
  private readonly stopping = new AbortController();
  private loop?: Promise<void>;

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
  ) {
    super(manager);
  }

  onApplicationBootstrap(): void {
    // Deleted documents of every tenant: their points are removed by base, whatever its tenant.
    const ctx = AppContext.create("worker:knowledge-purge").unscoped();
    this.loop = poll(
      this.stopping.signal,
      env.KNOWLEDGE_POLL_INTERVAL_MS,
      async () => (await this.purgeDeleted(ctx, PURGE_BATCH)) === PURGE_BATCH,
      (error) => this.logger.error(`knowledge purge round failed: ${String(error)}`),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await this.loop;
  }

  /** Daily: points whose base or source was deleted while Qdrant failed. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanOrphans(): Promise<void> {
    await this.removeOrphans(AppContext.create("cron:knowledge-orphans").unscoped()).catch((error: unknown) => {
      this.logger.error(`knowledge orphan cleanup failed: ${String(error)}`);
    });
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
}
