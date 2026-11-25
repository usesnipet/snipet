import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { CrudController, Ctx, ZodPipe } from "@snipet/server-common";
import { Role, searchKnowledgeSchema } from "@snipet/shared";

import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";

import { KnowledgeBase } from "../entities/knowledge-base.entity.js";
import { KnowledgeBaseService } from "../services/knowledge-base.service.js";
import { KnowledgeDocumentService } from "../services/knowledge-document.service.js";
import { KnowledgeSearchService } from "../services/knowledge-search.service.js";
import {
  createKnowledgeBaseSchema,
  findKnowledgeBasesSchema,
  findKnowledgeDocumentsSchema,
  updateKnowledgeBaseSchema,
} from "../knowledge.dto.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { FilterQuery } from "@snipet/server-common";
import type { SearchKnowledge } from "@snipet/shared";
import type { KnowledgeDocument } from "../entities/knowledge-document.entity.js";

@Private(UserAuth(Role.Admin))
@Controller("knowledge-bases")
export class KnowledgeBaseController extends CrudController<KnowledgeBase, AppContext>({
  create: createKnowledgeBaseSchema,
  update: updateKnowledgeBaseSchema,
  filter: findKnowledgeBasesSchema,
}) {
  constructor(
    override readonly service: KnowledgeBaseService,
    private readonly knowledgeDocumentService: KnowledgeDocumentService,
    private readonly knowledgeSearchService: KnowledgeSearchService,
  ) {
    super(service);
  }

  /** Documents per status of every base, for the list and the base's page. */
  @Get("document-counts")
  countDocuments(@Ctx() ctx: AppContext) {
    return this.knowledgeDocumentService.countByStatus(ctx);
  }

  /** 404 for a base that doesn't exist, rather than an empty page. */
  @Get(":id/documents")
  async findDocuments(
    @Ctx() ctx: AppContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodPipe(findKnowledgeDocumentsSchema)) query: FilterQuery<KnowledgeDocument>,
  ) {
    await this.service.findById(ctx, id);
    return this.knowledgeDocumentService.filter(ctx, id, query);
  }

  /** The base's test search: the chunks an agent would get for this query. */
  @Post(":id/search")
  @HttpCode(200)
  async search(
    @Ctx() ctx: AppContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(searchKnowledgeSchema)) dto: SearchKnowledge,
  ) {
    await this.service.findById(ctx, id);
    return this.knowledgeSearchService.search(ctx, [id], dto);
  }
}
