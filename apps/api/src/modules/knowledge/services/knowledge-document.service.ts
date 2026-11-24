import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { KnowledgeDocument } from "../entities/knowledge-document.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { FilterQuery } from "@snipet/server-common";
import type { Paginated } from "@snipet/shared";

@Injectable()
export class KnowledgeDocumentService extends BaseService<AppContext> {
  constructor(manager: EntityManager) {
    super(manager);
  }

  /** A page of the base's documents. */
  async filter(
    ctx: AppContext,
    knowledgeBaseId: string,
    { where, order, take, skip }: FilterQuery<KnowledgeDocument>,
  ): Promise<Paginated<KnowledgeDocument>> {
    const [data, total] = await this.repositoryOf(ctx, KnowledgeDocument).findAndCount({
      where: { ...where, knowledgeBaseId },
      order,
      take,
      skip,
    });
    return { data, total, skip, take };
  }
}
