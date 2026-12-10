import { LLMDriverRegistry, LLMManifestRegistry } from "#src/core/llm/llm.registry.js";
import { ConnectionSyncService } from "#src/common/connection-sync/connection-sync.service.js";
import { ModelPricesService } from "#src/modules/usage/model-prices.service.js";
import { uniqueSortedBy } from "#src/utils/sort/index.js";
import { Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";

import { LlmConnectionEntity, managedLlmOf } from "../llm-connection.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { LLMDrivers } from "#src/core/llm/driver.js";
import type { LLMManifest } from "@snipet/shared/core";

/**
 * Keeps each connection's models in line with its models driver. A managed
 * connection keeps only the models MANAGED_LLMS allows that have a price:
 * an unpriced one would cost nothing against the plan's managed credits.
 */
@Injectable()
export class LlmConnectionSyncService extends ConnectionSyncService<LlmConnectionEntity, LLMManifest, LLMDrivers> {
  override readonly keyField = "llmKey";

  constructor(
    manager: EntityManager,
    registry: LLMManifestRegistry,
    drivers: LLMDriverRegistry,
    private readonly modelPricesService: ModelPricesService,
  ) {
    super(manager, LlmConnectionEntity, registry, drivers);
  }

  protected async fields(
    _ctx: AppContext,
    conn: LlmConnectionEntity,
    manifest: LLMManifest,
  ): Promise<Partial<LlmConnectionEntity>> {
    const { driver, options } = this.drivers.resolve(manifest, "models", conn.config)!;
    let models = await driver.listModels(options);
    if (conn.managed) {
      const allowed = managedLlmOf(conn.llmKey)?.models ?? [];
      models = models.filter((model) => allowed.includes(model.key) && this.modelPricesService.find(model.key));
      // Recorded as the sync error, so a MANAGED_LLMS typo shows on the connection instead of an empty list.
      if (!models.length) {
        throw new Error(`none of MANAGED_LLMS's models (${allowed.join(", ")}) is listed by the llm with a price`);
      }
    }
    return { models: uniqueSortedBy(models, (m) => m.key) };
  }
}
