import { AppContext } from "#src/common/context/app-context.js";
import { KnowledgeBaseEntity } from "#src/modules/knowledge/base/knowledge-base.entity.js";
import { KnowledgeSearchService } from "#src/modules/knowledge/base/knowledge-search.service.js";
import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager, In } from "typeorm";

import type { KnowledgeBaseInfo, KnowledgeStore } from "#src/core/store/knowledge.store.js";
import type { KnowledgeSearchHit } from "@snipet/shared";

/** The core's KnowledgeStore on the knowledge_bases table and the knowledge module's search. */
@Injectable()
export class DatabaseKnowledgeStore extends BaseService<AppContext> implements KnowledgeStore {
  constructor(
    protected readonly manager: EntityManager,
    private readonly knowledgeSearchService: KnowledgeSearchService,
  ) {
    super(manager);
  }

  async find(ctx: AppContext, ids: string[]): Promise<KnowledgeBaseInfo[]> {
    if (!ids.length) return [];
    return this.repositoryOf(ctx, KnowledgeBaseEntity).find({
      select: { id: true, name: true, description: true },
      where: { id: In(ids) },
    });
  }

  search(ctx: AppContext, ids: string[], query: string, limit: number): Promise<KnowledgeSearchHit[]> {
    return this.knowledgeSearchService.search(ctx, ids, { query, limit });
  }
}
