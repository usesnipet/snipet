import { QuotaService } from "#src/modules/quota/quota.service.js";
import { KNOWLEDGE_STORAGE_PREFIX } from "#src/drivers/knowledge-source/providers/upload/upload.source.js";
import { Storage } from "#src/infra/storage/storage.js";
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { CrudService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { LlmConnectionService } from "../../llm-connection/llm-connection.service.js";
import { KnowledgeVectorStore } from "../vector/knowledge-vector.store.js";

import { KnowledgeBaseEntity } from "./knowledge-base.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { CreateKnowledgeBase } from "@snipet/shared";

/** Embedded once when a base is created, to learn its vectors' size. */
const DIMENSION_PROBE = "dimension probe";

@Injectable()
export class KnowledgeBaseService extends CrudService<KnowledgeBaseEntity, AppContext> {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
    private readonly storage: Storage,
    private readonly quotaService: QuotaService,
  ) {
    super(manager, KnowledgeBaseEntity);
  }

  /**
   * Embeds a probe with the base's model, so a wrong connection or model fails
   * here rather than at the first document, and stores the vectors' size with
   * its Qdrant collection ready.
   */
  override async create(ctx: AppContext, dto: CreateKnowledgeBase): Promise<KnowledgeBaseEntity> {
    await this.quotaService.check(ctx, "knowledgeBases");
    const dimensions = await this.probeDimensions(ctx, dto);
    await this.knowledgeVectorStore.ensureCollection(ctx, dimensions);
    return super.create(ctx, { ...dto, embeddingDimensions: dto.embeddingDimensions ?? null, dimensions });
  }

  /**
   * Sources and documents go by cascade, then the base's points and uploaded
   * files. Points left by a failed delete are for the cleanup job; the base
   * stays deleted.
   */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    const knowledgeBase = await this.findById(ctx, id);
    await super.deleteById(ctx, id);
    await this.knowledgeVectorStore.deleteKnowledgeBase(ctx, knowledgeBase).catch((error: unknown) => {
      this.logger.warn(`points of knowledge base ${id} not deleted: ${String(error)}`);
    });
    await this.storage
      .deleteDir(KNOWLEDGE_STORAGE_PREFIX, id)
      .catch((error: unknown) => this.logger.warn(`files of knowledge base ${id} not deleted: ${String(error)}`));
  }

  /** The size of the model's vectors; a provider that ignores the asked size is refused, its vectors would not fit. */
  private async probeDimensions(ctx: AppContext, dto: CreateKnowledgeBase): Promise<number> {
    const target = { connectionId: dto.llmConnectionId, model: dto.embeddingModel };
    const { vectors } = await this.llmConnectionService.embed(ctx, target, [DIMENSION_PROBE], {
      dimensions: dto.embeddingDimensions,
      purpose: "document",
    });
    const dimensions = vectors[0].length;
    if (dto.embeddingDimensions !== undefined && dimensions !== dto.embeddingDimensions) {
      throw new BadRequestException(
        `"${dto.embeddingModel}" returned ${dimensions} dimensions instead of ${dto.embeddingDimensions}; it may not support a custom size`,
      );
    }
    return dimensions;
  }
}
