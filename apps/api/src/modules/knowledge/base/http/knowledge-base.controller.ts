import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";
import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { CrudController, Ctx, ZodPipe } from "@snipet/server-common";
import { Role, searchKnowledgeSchema } from "@snipet/shared";

import {
  createKnowledgeBaseSchema,
  findKnowledgeBasesSchema,
  updateKnowledgeBaseSchema,
} from "../knowledge-base.dto.js";
import { KnowledgeBaseEntity } from "../knowledge-base.entity.js";
import { KnowledgeBaseService } from "../knowledge-base.service.js";
import { KnowledgeSearchService } from "../knowledge-search.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { SearchKnowledge } from "@snipet/shared";

@Private(UserAuth(Role.Maintainer))
@Controller("knowledge-bases")
export class KnowledgeBaseController extends CrudController<KnowledgeBaseEntity, AppContext>({
  create: createKnowledgeBaseSchema,
  update: updateKnowledgeBaseSchema,
  filter: findKnowledgeBasesSchema,
}) {
  constructor(
    override readonly service: KnowledgeBaseService,
    private readonly knowledgeSearchService: KnowledgeSearchService,
  ) {
    super(service);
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
