import {
  BadRequestException,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CrudController, Ctx } from "@snipet/server-common";
import { Role } from "@snipet/shared";

import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";
import { env } from "#src/env.js";

import { KnowledgeSource } from "../entities/knowledge-source.entity.js";
import { KnowledgeDocumentService } from "../services/knowledge-document.service.js";
import { KnowledgeSourceService } from "../services/knowledge-source.service.js";
import { KnowledgeSyncService } from "../services/knowledge-sync.service.js";
import {
  createKnowledgeSourceSchema,
  findKnowledgeSourcesSchema,
  updateKnowledgeSourceSchema,
} from "../knowledge.dto.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { UploadedKnowledgeFile } from "../services/knowledge-document.service.js";

/** Admin only, and never returns credentials: secret config fields come back as placeholders. */
@Private(UserAuth(Role.Admin))
@Controller("knowledge-sources")
export class KnowledgeSourceController extends CrudController<KnowledgeSource, AppContext>({
  create: createKnowledgeSourceSchema,
  update: updateKnowledgeSourceSchema,
  filter: findKnowledgeSourcesSchema,
}) {
  constructor(
    override readonly service: KnowledgeSourceService,
    private readonly knowledgeSyncService: KnowledgeSyncService,
    private readonly knowledgeDocumentService: KnowledgeDocumentService,
  ) {
    super(service);
  }

  override serialize(ctx: AppContext, source: KnowledgeSource) {
    return this.service.mask(ctx, source);
  }

  /** The drivers a source can use, with their config forms. */
  @Get("manifests")
  listManifests(@Ctx() ctx: AppContext) {
    return this.service.listManifests(ctx);
  }

  /** Syncs now and returns the source, with the outcome in `lastSyncedError`; 409 while another sync runs. */
  @Post(":id/sync")
  @HttpCode(200)
  async sync(@Ctx() ctx: AppContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.service.findById(ctx, id);
    if (!(await this.knowledgeSyncService.sync(ctx, id))) throw new ConflictException("The source is already syncing");
    return this.serialize(ctx, await this.service.findById(ctx, id));
  }

  /** Multipart, in the `file` field; only for upload sources. */
  @Post(":id/documents")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: env.KNOWLEDGE_MAX_FILE_MB * 1024 * 1024 } }))
  upload(
    @Ctx() ctx: AppContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedKnowledgeFile | undefined,
  ) {
    if (!file) throw new BadRequestException("Send the file in the `file` field");
    return this.knowledgeDocumentService.upload(ctx, id, file);
  }

  @Delete(":id/documents/:documentId")
  @HttpCode(204)
  removeDocument(
    @Ctx() ctx: AppContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
  ) {
    return this.knowledgeDocumentService.remove(ctx, id, documentId);
  }
}
