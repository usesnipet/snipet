import { ConnectionService } from "#src/common/connection-sync/connection.service.js";
import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { KNOWLEDGE_STORAGE_PREFIX } from "#src/drivers/knowledge-source/providers/upload/upload.source.js";
import { Storage } from "#src/infra/storage/storage.js";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { EntityManager } from "typeorm";

import { KnowledgeSource } from "./knowledge-source.entity.js";
import { KnowledgeVectorStore } from "../vector/knowledge-vector.store.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { KnowledgeSourceDrivers } from "#src/core/knowledge/source.driver.js";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";
import type { DeepPartial, QueryDeepPartialEntity } from "typeorm";

/**
 * Sources of a knowledge base. The config is checked against the driver's
 * manifest, its secret fields never leave through `mask`, and a saved source
 * asks for a sync, so a wrong config shows up in `lastSyncedError` within seconds.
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
    private readonly storage: Storage,
  ) {
    super(manager, KnowledgeSource, knowledgeSourceManifestRegistry, knowledgeSourceDriverRegistry);
  }

  override async create(ctx: AppContext, dto: DeepPartial<KnowledgeSource>): Promise<KnowledgeSource> {
    return super.create(ctx, { ...dto, syncRequestedAt: new Date() });
  }

  override async updateById(ctx: AppContext, id: string, dto: QueryDeepPartialEntity<KnowledgeSource>): Promise<void> {
    const needsSync = dto.config !== undefined || dto.enabled === true;
    await super.updateById(ctx, id, needsSync ? { ...dto, syncRequestedAt: new Date() } : dto);
  }

  /** Asks the worker to sync the source */
  async requestSync(ctx: AppContext, id: string): Promise<void> {
    await this.repository(ctx).update(id, { syncRequestedAt: new Date() });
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
}
