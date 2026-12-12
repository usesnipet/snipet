import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { LlmConnectionService } from "../../../llm-connection/llm-connection.service.js";
import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeVectorStore, pointIdsOf } from "../../vector/knowledge-vector.store.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import { KnowledgeDocumentStageWorker, StageInterrupted } from "./knowledge-document-stage.worker.js";

/** Chunks embedded and stored at a time, with a progress update after each batch. */
export const PROGRESS_BATCH = 64;

/** The text embedded for a chunk: its document's title and heading give it context it lacks on its own. */
export function indexedTextOf(title: string, heading: string | null, content: string): string {
  return `${heading ? `${title} > ${heading}` : title}\n\n${content}`;
}

/**
 * The second stage of indexing: embeds the staged chunks of an extracted
 * document and stores them as points in its base's Qdrant collection, a
 * batch at a time, then removes the points of text the document no longer
 * has, drops the staged chunks and marks it indexed. A point's id comes from
 * its text, so a chunk whose point exists keeps its vector: a retry or a new
 * version only embeds the text that changed. Bound by the embedding provider,
 * not memory; a failure here never fetches or parses the file again.
 */
@Injectable()
export class KnowledgeDocumentEmbedWorker extends KnowledgeDocumentStageWorker {
  protected readonly logger = new Logger(KnowledgeDocumentEmbedWorker.name);
  protected readonly queuedStatus = KnowledgeDocumentStatus.EXTRACTED;
  protected readonly workingStatus = KnowledgeDocumentStatus.EMBEDDING;
  // No file in memory: one lane of any size.
  protected readonly lanes = [{ minBytes: 0, maxBytes: null, loops: env.KNOWLEDGE_EMBED_CONCURRENCY }];

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
  ) {
    super(manager);
  }

  /**
   * Stores the staged chunks batch by batch, embedding only those without a
   * point. While it runs, a search sees the old and new versions of the
   * document mixed, until the stale points are removed at the end.
   */
  protected async process(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    const knowledgeBase = await this.repositoryOf(ctx, KnowledgeBaseEntity).findOneByOrFail({
      id: document.knowledgeBaseId,
    });
    const chunks = await this.repositoryOf(ctx, KnowledgeChunkEntity).find({
      where: { documentId: document.id },
      order: { position: "ASC" },
    });
    const indexedTexts = chunks.map((chunk) => indexedTextOf(document.title, chunk.heading, chunk.content));
    const ids = pointIdsOf(document.id, indexedTexts);
    const documentRepo = this.repositoryOf(ctx, KnowledgeDocumentEntity);
    await documentRepo.update(this.held(document), { chunksTotal: chunks.length, chunksEmbedded: 0 });
    for (let start = 0; start < chunks.length; start += PROGRESS_BATCH) {
      if (this.stopping.signal.aborted) throw new StageInterrupted();
      const end = Math.min(start + PROGRESS_BATCH, chunks.length);
      const batchIds = ids.slice(start, end);
      const vectors = await this.vectorsOf(ctx, knowledgeBase, batchIds, indexedTexts.slice(start, end));
      const embedded = chunks.slice(start, end).map((chunk, i) => ({
        id: batchIds[i],
        position: chunk.position,
        content: chunk.content,
        heading: chunk.heading,
        page: chunk.page,
        indexedText: indexedTexts[start + i],
        vector: vectors[i],
      }));
      await this.knowledgeVectorStore.upsertPoints(ctx, knowledgeBase, document, embedded);
      await documentRepo.update(this.held(document), { chunksEmbedded: end });
    }
    await this.knowledgeVectorStore.deleteStalePoints(ctx, knowledgeBase, document.id, ids);
    await this.transaction(ctx, async (ctx) => {
      const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(this.held(document), {
        status: KnowledgeDocumentStatus.INDEXED,
        error: null,
        attempts: 0,
        indexedAt: new Date(),
      });
      if (affected) await this.repositoryOf(ctx, KnowledgeChunkEntity).delete({ documentId: document.id });
    });
  }

  /** The vectors of a batch: those its points already have, the rest embedded by the base's model. */
  private async vectorsOf(
    ctx: AppContext,
    knowledgeBase: KnowledgeBaseEntity,
    ids: string[],
    texts: string[],
  ): Promise<number[][]> {
    const known = await this.knowledgeVectorStore.vectorsOf(ctx, knowledgeBase, ids);
    const missing = ids.flatMap((id, i) => (known.has(id) ? [] : [i]));
    if (missing.length) {
      const response = await this.llmConnectionService.embed(
        ctx,
        { connectionId: knowledgeBase.llmConnectionId, model: knowledgeBase.embeddingModel },
        missing.map((i) => texts[i]),
        { dimensions: knowledgeBase.embeddingDimensions ?? undefined, purpose: "document" },
      );
      const wrongSize = response.vectors.find((vector) => vector.length !== knowledgeBase.dimensions);
      if (wrongSize) {
        throw new Error(`the model returned ${wrongSize.length} dimensions, the base has ${knowledgeBase.dimensions}`);
      }
      missing.forEach((i, j) => known.set(ids[i], response.vectors[j]));
    }
    return ids.map((id) => known.get(id)!);
  }
}
