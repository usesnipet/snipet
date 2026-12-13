import { QuotaService } from "#src/modules/quota/quota.service.js";
import { KNOWLEDGE_STORAGE_PREFIX } from "#src/drivers/knowledge-source/providers/upload/upload.source.js";
import { Storage } from "#src/infra/storage/storage.js";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { createHash, randomUUID } from "node:crypto";
import { extname } from "node:path";
import { EntityManager } from "typeorm";

import { KnowledgeSourceEntity } from "../source/knowledge-source.entity.js";

import { KnowledgeDocumentEntity } from "./knowledge-document.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { FilterQuery } from "@snipet/server-common";
import type { KnowledgeDocumentCounts, Paginated } from "@snipet/shared";

/** A file as the upload route receives it. */
export interface UploadedKnowledgeFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

@Injectable()
export class KnowledgeDocumentService extends BaseService<AppContext> {
  constructor(
    manager: EntityManager,
    private readonly storage: Storage,
    private readonly quotaService: QuotaService,
  ) {
    super(manager);
  }

  /** A page of the base's documents. */
  async filter(
    ctx: AppContext,
    knowledgeBaseId: string,
    { where, order, take, skip }: FilterQuery<KnowledgeDocumentEntity>,
  ): Promise<Paginated<KnowledgeDocumentEntity>> {
    const [data, total] = await this.repositoryOf(ctx, KnowledgeDocumentEntity).findAndCount({
      where: { ...where, knowledgeBaseId },
      order,
      take,
      skip,
    });
    return { data, total, skip, take };
  }

  /** Every base's documents per status, in one query. */
  async countByStatus(ctx: AppContext): Promise<KnowledgeDocumentCounts> {
    const query = this.repositoryOf(ctx, KnowledgeDocumentEntity)
      .createQueryBuilder("document")
      .select(`document."knowledgeBaseId"`, "knowledgeBaseId")
      .addSelect("document.status", "status")
      .addSelect("count(*)", "count")
      .groupBy(`document."knowledgeBaseId"`)
      .addGroupBy("document.status");
    const rows = await ctx
      .scopeQuery(query)
      .getRawMany<{ knowledgeBaseId: string; status: KnowledgeDocumentStatus; count: string }>();
    const counts: KnowledgeDocumentCounts = {};
    for (const { knowledgeBaseId, status, count } of rows) {
      (counts[knowledgeBaseId] ??= {})[status] = Number(count);
    }
    return counts;
  }

  /**
   * Stores the file and adds it to an upload source as a pending document.
   * The key is fresh, never the client's name, which only becomes the title.
   */
  async upload(ctx: AppContext, sourceId: string, file: UploadedKnowledgeFile): Promise<KnowledgeDocumentEntity> {
    const source = await this.uploadSourceOf(ctx, sourceId);
    await this.quotaService.checkFileSize(ctx, file.buffer.length);
    await this.quotaService.check(ctx, "knowledgeDocuments");
    const externalId = `kb_${source.knowledgeBaseId}/src_${source.id}/${randomUUID()}${extname(file.originalname)}`;
    const mimeType = file.mimetype && file.mimetype !== "application/octet-stream" ? file.mimetype : null;
    await this.storage.put(KNOWLEDGE_STORAGE_PREFIX, externalId, file.buffer, mimeType ?? "application/octet-stream");
    return this.repositoryOf(ctx, KnowledgeDocumentEntity).save({
      knowledgeBaseId: source.knowledgeBaseId,
      sourceId: source.id,
      externalId,
      version: createHash("sha256").update(file.buffer).digest("hex"),
      title: file.originalname,
      url: null,
      mimeType,
      size: file.buffer.length,
      status: KnowledgeDocumentStatus.PENDING,
    });
  }

  /** Marks an uploaded document deleted, for the worker to remove its points, and removes its file. */
  async remove(ctx: AppContext, sourceId: string, documentId: string): Promise<void> {
    await this.uploadSourceOf(ctx, sourceId);
    const documentRepo = this.repositoryOf(ctx, KnowledgeDocumentEntity);
    const document = await documentRepo.findOneBy({ id: documentId, sourceId });
    if (!document) throw new NotFoundException("KnowledgeDocument not found");
    await documentRepo.update(document.id, { status: KnowledgeDocumentStatus.DELETED });
    await this.storage.delete(KNOWLEDGE_STORAGE_PREFIX, document.externalId);
  }

  /**
   * Queues the base's failed documents again, or only `documentId`, with
   * their tries reset: for a failure the file didn't cause, such as the
   * embedding provider being down. Returns how many were queued.
   */
  async retryFailed(ctx: AppContext, knowledgeBaseId: string, documentId?: string): Promise<number> {
    const { affected } = await this.repositoryOf(ctx, KnowledgeDocumentEntity).update(
      { knowledgeBaseId, status: KnowledgeDocumentStatus.FAILED, ...(documentId && { id: documentId }) },
      { status: KnowledgeDocumentStatus.PENDING, attempts: 0, error: null },
    );
    return affected ?? 0;
  }

  /** The source, refused unless it takes uploads: other sources' documents come and go with the source. */
  private async uploadSourceOf(ctx: AppContext, sourceId: string): Promise<KnowledgeSourceEntity> {
    const source = await this.repositoryOf(ctx, KnowledgeSourceEntity).findOneBy({ id: sourceId });
    if (!source) throw new NotFoundException("KnowledgeSource not found");
    if (source.driver !== "upload") throw new BadRequestException("Only upload sources take files");
    return source;
  }
}
