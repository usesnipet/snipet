import { ConnectionService } from "#src/common/connection-sync/connection.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { KNOWLEDGE_STORAGE_PREFIX } from "#src/drivers/knowledge-source/providers/upload/upload.source.js";
import { Storage } from "#src/infra/storage/storage.js";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { EntityManager } from "typeorm";

import { KnowledgeSource } from "../entities/knowledge-source.entity.js";

import { KnowledgeSyncService } from "./knowledge-sync.service.js";
import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

import type { KnowledgeSourceDrivers } from "#src/core/knowledge/source.driver.js";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";
import type { DeepPartial, QueryDeepPartialEntity } from "typeorm";

/**
 * Sources of a knowledge base. The config is checked against the driver's
 * manifest, its secret fields never leave through `mask`, and a saved source
 * is synced right away, so a wrong config shows up in `lastSyncedError`.
 */
@Injectable()
export class KnowledgeSourceService extends ConnectionService<
  KnowledgeSource,
  KnowledgeSourceManifest,
  KnowledgeSourceDrivers
> {
  protected readonly keyField = "driver";
  private readonly logger = new Logger(KnowledgeSourceService.name);

  constructor(
    manager: EntityManager,
    knowledgeSourceManifestRegistry: KnowledgeSourceManifestRegistry,
    knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly knowledgeSyncService: KnowledgeSyncService,
    private readonly storage: Storage,
  ) {
    super(manager, KnowledgeSource, knowledgeSourceManifestRegistry, knowledgeSourceDriverRegistry);
  }

  override async create(ctx: AppContext, dto: DeepPartial<KnowledgeSource>): Promise<KnowledgeSource> {
    const source = await super.create(ctx, dto);
    this.syncInBackground(ctx, source.id);
    return source;
  }

  override async updateById(ctx: AppContext, id: string, dto: QueryDeepPartialEntity<KnowledgeSource>): Promise<void> {
    await super.updateById(ctx, id, dto);
    if (dto.config !== undefined || dto.enabled === true) this.syncInBackground(ctx, id);
  }

  /** Documents go by cascade, then the source's points and uploaded files. Leftovers are for the cleanup job. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    const source = await this.repository(ctx).findOne({ where: { id }, relations: { knowledgeBase: true } });
    if (!source) throw new NotFoundException("KnowledgeSource not found");
    await super.deleteById(ctx, id);
    await this.knowledgeVectorStore.deleteSource(ctx, source.knowledgeBase!, id).catch((error: unknown) => {
      this.logger.warn(`points of knowledge source ${id} not deleted: ${String(error)}`);
    });
    // ponytail: uploaded files left by a failed delete stay in the storage; no job sweeps them.
    await this.storage
      .deleteDir(KNOWLEDGE_STORAGE_PREFIX, `${source.knowledgeBaseId}/${id}`)
      .catch((error: unknown) => this.logger.warn(`files of knowledge source ${id} not deleted: ${String(error)}`));
  }

  /** Not awaited: listing a big bucket outlasts the request. Its own context, since the request's ends first. */
  private syncInBackground(ctx: AppContext, id: string): void {
    void this.knowledgeSyncService
      .sync(AppContext.create(`knowledge-source:sync:${ctx.requestId}`), id)
      .catch((error: unknown) => this.logger.warn(`sync of knowledge source ${id} failed to start: ${String(error)}`));
  }
}
