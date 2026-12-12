import { AppContext } from "#src/common/context/app-context.js";
import { KnowledgeSourceDriverRegistry } from "#src/core/knowledge/source.registry.js";
import { env } from "#src/env.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { Injectable, Logger } from "@nestjs/common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { extractChunks, UnreadableDocumentError } from "../ingestion/document.extractor.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import { KnowledgeDocumentStageWorker } from "./knowledge-document-stage.worker.js";

import type { DocumentChunk } from "../ingestion/document.extractor.js";

/** Chunk rows per insert, well under Postgres' 65535 parameters a query. */
const INSERT_BATCH = 1000;

/**
 * The first stage of indexing: fetches a pending document from its source,
 * parses it into chunks and stages them in knowledge_chunks for the
 * embedding. The memory-heavy part, since the whole file is held while it is
 * parsed; the file is let go once its chunks are stored.
 */
@Injectable()
export class KnowledgeDocumentExtractWorker extends KnowledgeDocumentStageWorker {
  protected readonly logger = new Logger(KnowledgeDocumentExtractWorker.name);
  protected readonly queuedStatus = KnowledgeDocumentStatus.PENDING;
  protected readonly workingStatus = KnowledgeDocumentStatus.EXTRACTING;
  protected readonly concurrency = env.KNOWLEDGE_EXTRACT_CONCURRENCY;
  protected readonly memoryBudget = env.KNOWLEDGE_EXTRACT_BUDGET_MB * 2 ** 20;

  constructor(
    manager: EntityManager,
    private readonly knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
    private readonly quotaService: QuotaService,
  ) {
    super(manager);
  }

  /**
   * Stages the document's chunks, replacing those of an earlier try, and
   * marks it extracted with its tries reset for the embedding.
   */
  protected async process(ctx: AppContext, document: KnowledgeDocumentEntity): Promise<void> {
    const { chunks, mimeType } = await this.extract(ctx, document);
    await this.transaction(ctx, async (ctx) => {
      const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(this.held(document), {
        status: KnowledgeDocumentStatus.EXTRACTED,
        mimeType,
        chunksTotal: chunks.length,
        chunksEmbedded: 0,
        attempts: 0,
        error: null,
      });
      if (!affected) return;
      const chunkRepo = this.repositoryOf(ctx, KnowledgeChunkEntity);
      await chunkRepo.delete({ documentId: document.id });
      for (let start = 0; start < chunks.length; start += INSERT_BATCH) {
        await chunkRepo.insert(
          chunks.slice(start, start + INSERT_BATCH).map((chunk, index) => ({
            tenantId: document.tenantId,
            documentId: document.id,
            position: start + index,
            ...chunk,
          })),
        );
      }
    });
  }

  /** The document's chunks and the MIME type its source gave. */
  private async extract(
    ctx: AppContext,
    document: KnowledgeDocumentEntity,
  ): Promise<{ chunks: DocumentChunk[]; mimeType: string | null }> {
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
    return { chunks: await extractChunks(file.body, mimeType, document.externalId), mimeType };
  }
}
