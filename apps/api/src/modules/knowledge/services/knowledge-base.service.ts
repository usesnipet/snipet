import { Injectable, Logger } from "@nestjs/common";
import { CrudService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { KnowledgeBase } from "../entities/knowledge-base.entity.js";
import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

import type { AppContext } from "#src/common/context/app-context.js";

@Injectable()
export class KnowledgeBaseService extends CrudService<KnowledgeBase, AppContext> {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
  ) {
    super(manager, KnowledgeBase);
  }

  /**
   * Sources and documents go by cascade, then the base's points. Points left by
   * a failed delete are for the cleanup job; the base stays deleted.
   */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    const knowledgeBase = await this.findById(ctx, id);
    await super.deleteById(ctx, id);
    await this.knowledgeVectorStore.deleteKnowledgeBase(ctx, knowledgeBase).catch((error: unknown) => {
      this.logger.warn(`points of knowledge base ${id} not deleted: ${String(error)}`);
    });
  }
}
