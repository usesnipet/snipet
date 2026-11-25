import { KnowledgeSourceDriverRegistry } from "#src/core/knowledge/source.registry.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager, In } from "typeorm";

import { LlmConnectionService } from "../../llm-connection/llm-connection.service.js";
import { KnowledgeBase } from "../entities/knowledge-base.entity.js";
import { KnowledgeDocument } from "../entities/knowledge-document.entity.js";
import { KnowledgeSource } from "../entities/knowledge-source.entity.js";
import { chunkSections } from "../ingestion/document.chunker.js";
import { parseDocument, UnreadableDocumentError } from "../ingestion/document.parser.js";

import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

import type { AppContext } from "#src/common/context/app-context.js";

/** Tries per document before it is marked failed. */
export const MAX_ATTEMPTS = 3;

/** Longest error message kept on a document. */
const MAX_ERROR_LENGTH = 1000;

/** The text embedded for a chunk: its document's title and heading give it context it lacks on its own. */
export function indexedTextOf(title: string, heading: string | null, content: string): string {
  return `${heading ? `${title} > ${heading}` : title}\n\n${content}`;
}

/**
 * Turns pending documents into points in their base's Qdrant collection, and
 * removes the points of deleted ones. The worker calls it; every method takes
 * documents the database handed to this process alone (SKIP LOCKED).
 */
@Injectable()
export class KnowledgeIngestionService extends BaseService<AppContext> {
  private readonly logger = new Logger(KnowledgeIngestionService.name);

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
    private readonly knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
  ) {
    super(manager);
  }

  /** Marks up to `limit` pending documents as processing and returns them, oldest first. */
  async claim(ctx: AppContext, limit: number): Promise<KnowledgeDocument[]> {
    const result: unknown = await (ctx.tx ?? this.manager).query(
      `WITH picked AS (
         SELECT id FROM knowledge_documents WHERE status = $1 ORDER BY "updatedAt" LIMIT $2 FOR UPDATE SKIP LOCKED
       )
       UPDATE knowledge_documents d SET status = $3, "updatedAt" = now()
       FROM picked WHERE d.id = picked.id RETURNING d.*`,
      [KnowledgeDocumentStatus.PENDING, limit, KnowledgeDocumentStatus.PROCESSING],
    );
    // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
    const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as object[];
    return this.repositoryOf(ctx, KnowledgeDocument).create(rows);
  }

  /**
   * Puts documents left processing by a process that died back to pending.
   * The reindex is idempotent, so one that was only slow is merely redone.
   */
  async recoverStuck(ctx: AppContext, olderThanMs: number): Promise<number> {
    const { affected } = await this.repositoryOf(ctx, KnowledgeDocument)
      .createQueryBuilder()
      .update()
      .set({ status: KnowledgeDocumentStatus.PENDING })
      .where("status = :status", { status: KnowledgeDocumentStatus.PROCESSING })
      .andWhere(`"updatedAt" < now() - make_interval(secs => :seconds)`, { seconds: olderThanMs / 1000 })
      .execute();
    if (affected) this.logger.warn(`${affected} knowledge documents stuck processing put back to pending`);
    return affected ?? 0;
  }

  /**
   * Removes up to `limit` deleted documents: their points, then their rows.
   * Locked until done, so a failed Qdrant call leaves them to the next round.
   */
  async purgeDeleted(ctx: AppContext, limit: number): Promise<number> {
    return this.transaction(ctx, async (ctx) => {
      const documents = await this.repositoryOf(ctx, KnowledgeDocument)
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
      if (documents.length) await this.repositoryOf(ctx, KnowledgeDocument).delete(documents.map((d) => d.id));
      return documents.length;
    });
  }

  /**
   * Removes points Postgres no longer knows: of bases or sources deleted
   * while Qdrant failed, and of a base left in a collection of another size.
   * Returns how many bases and sources were cleaned.
   */
  async cleanOrphans(ctx: AppContext): Promise<number> {
    let cleaned = 0;
    for (const dimensions of await this.knowledgeVectorStore.collectionSizes(ctx)) {
      const ids = await this.knowledgeVectorStore.knowledgeBaseIdsIn(ctx, dimensions);
      if (!ids.length) continue;
      const knowledgeBases = await this.repositoryOf(ctx, KnowledgeBase).find({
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
        const sources = await this.repositoryOf(ctx, KnowledgeSource).find({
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
  async index(ctx: AppContext, document: KnowledgeDocument): Promise<void> {
    const repo = this.repositoryOf(ctx, KnowledgeDocument);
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

  /** The document's points, replaced; returns the MIME type the source gave. */
  private async indexPoints(ctx: AppContext, document: KnowledgeDocument): Promise<string | null> {
    const knowledgeBase = await this.repositoryOf(ctx, KnowledgeBase).findOneByOrFail({ id: document.knowledgeBaseId });
    const source = await this.repositoryOf(ctx, KnowledgeSource).findOneByOrFail({ id: document.sourceId });
    const driver = this.knowledgeSourceDriverRegistry.get("source", source.driver);
    const file = await driver.fetch(driver.validateOptions(source.config), document.externalId);
    if (file.body.length > env.KNOWLEDGE_MAX_FILE_MB * 1024 * 1024) {
      throw new UnreadableDocumentError(`file is larger than ${env.KNOWLEDGE_MAX_FILE_MB} MB`);
    }
    const mimeType = file.mimeType ?? document.mimeType;
    const chunks = chunkSections(await parseDocument(file.body, mimeType, document.externalId));
    const indexedTexts = chunks.map((chunk) => indexedTextOf(document.title, chunk.heading, chunk.content));
    const { vectors } = indexedTexts.length
      ? await this.llmConnectionService.embed(
          ctx,
          { connectionId: knowledgeBase.llmConnectionId, model: knowledgeBase.embeddingModel },
          indexedTexts,
          knowledgeBase.embeddingDimensions ?? undefined,
        )
      : { vectors: [] };
    const wrongSize = vectors.find((vector) => vector.length !== knowledgeBase.dimensions);
    if (wrongSize) {
      throw new Error(`the model returned ${wrongSize.length} dimensions, the base has ${knowledgeBase.dimensions}`);
    }
    const embedded = chunks.map((chunk, i) => ({ ...chunk, indexedText: indexedTexts[i], vector: vectors[i] }));
    await this.knowledgeVectorStore.upsertDocument(ctx, knowledgeBase, document, embedded);
    return mimeType;
  }
}
