import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { LlmConnectionService } from "../../../llm-connection/llm-connection.service.js";
import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeVectorStore } from "../../vector/knowledge-vector.store.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import { KnowledgeDocumentStageWorker, StageInterrupted } from "./knowledge-document-stage.worker.js";

/** Chunks embedded between two progress updates of a document. */
export const PROGRESS_BATCH = 64;

/** The text embedded for a chunk: its document's title and heading give it context it lacks on its own. */
export function indexedTextOf(title: string, heading: string | null, content: string): string {
  return `${heading ? `${title} > ${heading}` : title}\n\n${content}`;
}

/**
 * The second stage of indexing: embeds the staged chunks of an extracted
 * document, stores them as points in its base's Qdrant collection, then
 * drops the staged chunks and marks it indexed. Bound by the embedding
 * provider, not memory; a failure here never fetches or parses the file again.
 */
@Injectable()
export class KnowledgeDocumentEmbedWorker extends KnowledgeDocumentStageWorker {
  protected readonly logger = new Logger(KnowledgeDocumentEmbedWorker.name);
  protected readonly queuedStatus = KnowledgeDocumentStatus.EXTRACTED;
  protected readonly workingStatus = KnowledgeDocumentStatus.EMBEDDING;
  protected readonly concurrency = env.KNOWLEDGE_EMBED_CONCURRENCY;

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
  ) {
    super(manager);
  }

  /**
   * Embeds every staged chunk, then stores the points at once, so a search
   * never sees half a new version.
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
    const vectors = await this.embedWithProgress(ctx, knowledgeBase, document, indexedTexts);
    const wrongSize = vectors.find((vector) => vector.length !== knowledgeBase.dimensions);
    if (wrongSize) {
      throw new Error(`the model returned ${wrongSize.length} dimensions, the base has ${knowledgeBase.dimensions}`);
    }
    const embedded = chunks.map((chunk, i) => ({
      content: chunk.content,
      heading: chunk.heading,
      page: chunk.page,
      indexedText: indexedTexts[i],
      vector: vectors[i],
    }));
    await this.knowledgeVectorStore.upsertDocument(ctx, knowledgeBase, document, embedded);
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

  /**
   * The texts' vectors, PROGRESS_BATCH at a time, recording on the document
   * how many are done after each batch. Stops between batches once the
   * worker is stopping.
   */
  private async embedWithProgress(
    ctx: AppContext,
    knowledgeBase: KnowledgeBaseEntity,
    document: KnowledgeDocumentEntity,
    texts: string[],
  ): Promise<number[][]> {
    const documentRepo = this.repositoryOf(ctx, KnowledgeDocumentEntity);
    await documentRepo.update(this.held(document), { chunksTotal: texts.length, chunksEmbedded: 0 });
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += PROGRESS_BATCH) {
      if (this.stopping.signal.aborted) throw new StageInterrupted();
      const response = await this.llmConnectionService.embed(
        ctx,
        { connectionId: knowledgeBase.llmConnectionId, model: knowledgeBase.embeddingModel },
        texts.slice(start, start + PROGRESS_BATCH),
        { dimensions: knowledgeBase.embeddingDimensions ?? undefined, purpose: "document" },
      );
      vectors.push(...response.vectors);
      await documentRepo.update(this.held(document), { chunksEmbedded: vectors.length });
    }
    return vectors;
  }
}
