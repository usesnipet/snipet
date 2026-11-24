import { Controller } from "@nestjs/common";
import { CrudController } from "@snipet/server-common";
import { Role } from "@snipet/shared";

import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";

import { KnowledgeSource } from "../entities/knowledge-source.entity.js";
import { KnowledgeSourceService } from "../services/knowledge-source.service.js";
import {
  createKnowledgeSourceSchema,
  findKnowledgeSourcesSchema,
  updateKnowledgeSourceSchema,
} from "../knowledge.dto.js";

import type { AppContext } from "#src/common/context/app-context.js";

/** Admin only, and never returns credentials: config values come back as placeholders. */
@Private(UserAuth(Role.Admin))
@Controller("knowledge-sources")
export class KnowledgeSourceController extends CrudController<KnowledgeSource, AppContext>({
  create: createKnowledgeSourceSchema,
  update: updateKnowledgeSourceSchema,
  filter: findKnowledgeSourcesSchema,
}) {
  constructor(override readonly service: KnowledgeSourceService) {
    super(service);
  }

  override serialize(ctx: AppContext, source: KnowledgeSource) {
    return this.service.mask(ctx, source);
  }
}
