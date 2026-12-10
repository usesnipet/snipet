import { QuotaService } from "#src/modules/quota/quota.service.js";
import { ConnectionService } from "#src/common/connection-sync/connection.service.js";
import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { KNOWLEDGE_STORAGE_PREFIX } from "#src/drivers/knowledge-source/providers/upload/upload.source.js";
import { Storage } from "#src/infra/storage/storage.js";
import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { KnowledgeSourceStatus } from "@snipet/shared";
import { EntityManager, Not } from "typeorm";

import { KnowledgeVectorStore } from "../vector/knowledge-vector.store.js";

import { KnowledgeSourceEntity } from "./knowledge-source.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { KnowledgeSourceDrivers } from "#src/core/knowledge/source.driver.js";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";
import type { DeepPartial, QueryDeepPartialEntity } from "typeorm";

/**
 * Sources of a knowledge base. The config is checked against the driver's
 * manifest, its secret fields never leave through `mask`, and a saved source
 * is synced (it starts pending), so a wrong config shows up in `lastSyncedError`
 * within seconds. A source can't be resynced or have its config changed while
 * it syncs.
 */
@Injectable()
export class KnowledgeSourceService extends ConnectionService<
  KnowledgeSourceEntity,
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
    private readonly quotaService: QuotaService,
  ) {
    super(manager, KnowledgeSourceEntity, knowledgeSourceManifestRegistry, knowledgeSourceDriverRegistry);
  }

  override async create(ctx: AppContext, dto: DeepPartial<KnowledgeSourceEntity>): Promise<KnowledgeSourceEntity> {
    await this.quotaService.check(ctx, "knowledgeSources");
    return super.create(ctx, dto);
  }

  override async updateById(
    ctx: AppContext,
    id: string,
    dto: QueryDeepPartialEntity<KnowledgeSourceEntity>,
  ): Promise<void> {
    const needsSync = dto.config !== undefined || dto.enabled === true;
    if (!needsSync) return super.updateById(ctx, id, dto);
    await this.transaction(ctx, async (ctx) => {
      await this.requestSync(ctx, id);
      await super.updateById(ctx, id, dto);
    });
  }

  /** A sync asked by hand: refused within the plan's wait since the last one. */
  async syncNow(ctx: AppContext, id: string): Promise<void> {
    const { lastSyncedAt } = await this.findById(ctx, id);
    await this.quotaService.checkManualSync(ctx, lastSyncedAt);
    await this.requestSync(ctx, id);
  }

  /** Puts the source pending for the worker; 409 while it syncs. */
  async requestSync(ctx: AppContext, id: string): Promise<void> {
    const { affected } = await this.repository(ctx).update(
      { id, status: Not(KnowledgeSourceStatus.SYNCING) },
      { status: KnowledgeSourceStatus.PENDING },
    );
    if (affected) return;
    await this.findById(ctx, id);
    throw new ConflictException("The source is syncing; try again when it ends");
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
