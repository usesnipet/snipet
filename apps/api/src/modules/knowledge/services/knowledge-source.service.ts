import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { CrudService, maskSecrets, restoreSecrets } from "@snipet/server-common";
import { EntityManager, QueryDeepPartialEntity } from "typeorm";

import { KnowledgeSource } from "../entities/knowledge-source.entity.js";
import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { JsonObject, UpdateKnowledgeSource } from "@snipet/shared";

@Injectable()
export class KnowledgeSourceService extends CrudService<KnowledgeSource, AppContext> {
  private readonly logger = new Logger(KnowledgeSourceService.name);

  constructor(
    manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
  ) {
    super(manager, KnowledgeSource);
  }

  /** The source as the API returns it: config values come back as placeholders. */
  mask(_ctx: AppContext, source: KnowledgeSource): KnowledgeSource {
    // ponytail: every config field is masked, since no driver manifest says which are secret yet; mask by manifest in stage 4.
    return { ...source, config: maskSecrets(source.config) };
  }

  /** Placeholders sent back in config keep the stored values. */
  override async updateById(ctx: AppContext, id: string, dto: QueryDeepPartialEntity<KnowledgeSource>): Promise<void> {
    const { config, ...rest } = dto as UpdateKnowledgeSource;
    if (!config) return super.updateById(ctx, id, rest);
    const stored = await this.findById(ctx, id);
    const fields = { ...rest, config: restoreSecrets<JsonObject>(config, stored.config) };
    await super.updateById(ctx, id, fields as QueryDeepPartialEntity<KnowledgeSource>);
  }

  /** Documents go by cascade, then the source's points. Points left by a failed delete are for the cleanup job. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    const source = await this.repository(ctx).findOne({ where: { id }, relations: { knowledgeBase: true } });
    if (!source) throw new NotFoundException("KnowledgeSource not found");
    await super.deleteById(ctx, id);
    await this.knowledgeVectorStore.deleteSource(ctx, source.knowledgeBase!, id).catch((error: unknown) => {
      this.logger.warn(`points of knowledge source ${id} not deleted: ${String(error)}`);
    });
  }
}
