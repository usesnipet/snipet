import { QuotaService } from "#src/modules/quota/quota.service.js";
import { ConnectionService } from "#src/common/connection-sync/connection.service.js";
import { CoreError, CoreErrorCode } from "#src/core/error.js";
import { LLMDriverRegistry, LLMManifestRegistry } from "#src/core/llm/llm.registry.js";
import { LLMRunner } from "#src/core/llm/llm.runner.js";
import { env } from "#src/env.js";
import { ForbiddenException, Injectable } from "@nestjs/common";
import { LLMManifest, LLMModel, LLMResponse, LLMStreamEvent, LLMTarget } from "@snipet/shared/core";
import { DeepPartial, EntityManager, QueryDeepPartialEntity } from "typeorm";

import { LlmConnectionEntity } from "./llm-connection.entity.js";
import { LlmConnectionSyncService } from "./sync/llm-connection-sync.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { ExecuteLLM, ExecuteLLMTarget } from "@snipet/shared";
import type { EmbeddingPurpose, EmbeddingResponse, LLMDrivers } from "#src/core/llm/driver.js";
/**
 * Service for managing LLM connections and running conversations.
 */
@Injectable()
export class LlmConnectionService extends ConnectionService<LlmConnectionEntity, LLMManifest, LLMDrivers> {
  protected readonly keyField = "llmKey";

  constructor(
    manager: EntityManager,
    llms: LLMManifestRegistry,
    drivers: LLMDriverRegistry,
    private readonly syncer: LlmConnectionSyncService,
    private readonly runner: LLMRunner,
    private readonly quotaService: QuotaService,
  ) {
    super(manager, LlmConnectionEntity, llms, drivers);
  }

  override async create(ctx: AppContext, dto: DeepPartial<LlmConnectionEntity>): Promise<LlmConnectionEntity> {
    await this.quotaService.check(ctx, "llmConnections");
    const { id } = await super.create(ctx, dto);
    void this.syncer.sync(ctx, id);
    return this.findById(ctx, id);
  }

  override async updateById(
    ctx: AppContext,
    id: string,
    dto: QueryDeepPartialEntity<LlmConnectionEntity>,
  ): Promise<void> {
    await this.checkNotManaged(ctx, id);
    await super.updateById(ctx, id, dto);
    if (dto.llmKey !== undefined || dto.config !== undefined) void this.syncer.sync(ctx, id);
  }

  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await this.checkNotManaged(ctx, id);
    await super.deleteById(ctx, id);
  }

  /** A managed connection's config is the platform's: none of it goes out, placeholders included. */
  override mask(ctx: AppContext, conn: LlmConnectionEntity): LlmConnectionEntity {
    return conn.managed ? ({ ...conn, config: {} } as LlmConnectionEntity) : super.mask(ctx, conn);
  }

  /**
   * Adds a managed connection for each MANAGED_LLMS entry, unsynced: sync
   * each once the caller's transaction commits.
   */
  async provisionManaged(ctx: AppContext): Promise<LlmConnectionEntity[]> {
    const repo = this.repository(ctx);
    return repo.save(
      env.MANAGED_LLMS.map(({ name, llmKey }) =>
        repo.create({ name, llmKey, config: {}, enabled: true, managed: true }),
      ),
    );
  }

  sync(ctx: AppContext, id: string): Promise<void> {
    return this.syncer.sync(ctx, id);
  }

  /** The connection's models as last synced, by key. */
  async findModels(ctx: AppContext, connectionId: string): Promise<LLMModel[]> {
    // No config: it would be decrypted for nothing.
    const conn = await this.repository(ctx).findOne({
      select: { id: true, models: true },
      where: { id: connectionId },
    });
    return conn?.models ?? [];
  }

  /** Models of connectionId, which must be a connection of llmKey. */
  async listLLMModels(ctx: AppContext, llmKey: string, connectionId: string): Promise<LLMModel[]> {
    const conn = await this.repository(ctx).findOne({
      select: { id: true, models: true },
      where: { id: connectionId, llmKey },
    });
    if (!conn) throw new CoreError(CoreErrorCode.NOT_FOUND, `connection "${connectionId}" of "${llmKey}" not found`);
    return conn.models;
  }

  /** Embeds the inputs with the connection's model; no failover, the vectors must all come from that model. */
  async embed(
    ctx: AppContext,
    target: ExecuteLLMTarget,
    inputs: string[],
    { dimensions, purpose, signal }: { dimensions?: number; purpose?: EmbeddingPurpose; signal?: AbortSignal } = {},
  ): Promise<EmbeddingResponse> {
    const [resolved] = await this.resolveTargets(ctx, [target]);
    return this.runner.embed({ target: resolved, inputs, dimensions, purpose, signal });
  }

  async generate(ctx: AppContext, dto: ExecuteLLM, signal?: AbortSignal): Promise<LLMResponse> {
    return this.runner.generate({ ...dto, targets: await this.resolveTargets(ctx, dto.targets), signal });
  }

  async *stream(ctx: AppContext, dto: ExecuteLLM, signal?: AbortSignal): AsyncGenerator<LLMStreamEvent> {
    yield* this.runner.stream({ ...dto, targets: await this.resolveTargets(ctx, dto.targets), signal });
  }

  /** Throws for a managed connection: the platform owns it. */
  private async checkNotManaged(ctx: AppContext, id: string): Promise<void> {
    const conn = await this.repository(ctx).findOne({ select: { id: true, managed: true }, where: { id } });
    if (conn?.managed) throw new ForbiddenException("This connection is provided by Snipet and can't be changed.");
  }

  /**
   * Each target with its connection's llm and config. A target whose
   * connection is gone, or whose model isn't among the connection's synced
   * models, comes back with the error instead, so the runner skips it rather
   * than failing the whole run.
   */
  async resolveTargets(ctx: AppContext, targets: ExecuteLLMTarget[]): Promise<LLMTarget[]> {
    // Asked once, and only when a managed target shows up.
    let hasManagedCredits: Promise<boolean> | undefined;
    return Promise.all(
      targets.map(async ({ connectionId, model }): Promise<LLMTarget> => {
        const conn = await this.repository(ctx).findOne({
          select: { id: true, llmKey: true, config: true, models: true, managed: true },
          where: { id: connectionId },
        });
        if (!conn) {
          return { status: "error", model, error: `connection "${connectionId}" not found` };
        }
        if (!conn.models.some((m) => m.key === model)) {
          return { status: "error", model, error: `model "${model}" not found` };
        }
        if (conn.managed && !(await (hasManagedCredits ??= this.quotaService.hasManagedCredits(ctx)))) {
          return { status: "error", model, error: "this month's managed LLM credits are used up" };
        }
        return { status: "success", llm: conn.llmKey, model, connectionId, connection: conn.config };
      }),
    );
  }
}
