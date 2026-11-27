import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";
import { Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { Ctx, ZodPipe } from "@snipet/server-common";
import { Role } from "@snipet/shared";

import { KnowledgeBaseService } from "../../base/knowledge-base.service.js";
import { findKnowledgeDocumentsSchema } from "../knowledge-document.dto.js";
import { KnowledgeDocumentService } from "../knowledge-document.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { FilterQuery } from "@snipet/server-common";
import type { KnowledgeDocument } from "../knowledge-document.entity.js";

@Private(UserAuth(Role.Admin))
@Controller("knowledge-documents")
export class KnowledgeDocumentController {
  constructor(
    private readonly knowledgeDocumentService: KnowledgeDocumentService,
    private readonly knowledgeBaseService: KnowledgeBaseService,
  ) {}

  /** Documents per status of every base, for the list and the base's page. */
  @Get("count")
  countDocuments(@Ctx() ctx: AppContext) {
    return this.knowledgeDocumentService.countByStatus(ctx);
  }

  /** 404 for a base that doesn't exist, rather than an empty page. */
  @Get(":knowledgeBaseId")
  async findDocuments(
    @Ctx() ctx: AppContext,
    @Param("knowledgeBaseId", ParseUUIDPipe) knowledgeBaseId: string,
    @Query(new ZodPipe(findKnowledgeDocumentsSchema)) query: FilterQuery<KnowledgeDocument>,
  ) {
    await this.knowledgeBaseService.findById(ctx, knowledgeBaseId);
    return this.knowledgeDocumentService.filter(ctx, knowledgeBaseId, query);
  }

  /** Queues every failed document of the base again. */
  @Post(":knowledgeBaseId/documents/retry")
  @HttpCode(200)
  async retryFailed(@Ctx() ctx: AppContext, @Param("knowledgeBaseId", ParseUUIDPipe) knowledgeBaseId: string) {
    await this.knowledgeBaseService.findById(ctx, knowledgeBaseId);
    return { retried: await this.knowledgeDocumentService.retryFailed(ctx, knowledgeBaseId) };
  }

  /** Queues one failed document again; 404 unless it is failed. */
  @Post(":knowledgeBaseId/documents/:documentId/retry")
  @HttpCode(200)
  async retryDocument(
    @Ctx() ctx: AppContext,
    @Param("knowledgeBaseId", ParseUUIDPipe) knowledgeBaseId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
  ) {
    await this.knowledgeBaseService.findById(ctx, knowledgeBaseId);
    const retried = await this.knowledgeDocumentService.retryFailed(ctx, knowledgeBaseId, documentId);
    if (!retried) throw new NotFoundException("No failed document with this id in the knowledge base");
    return { retried };
  }
}
