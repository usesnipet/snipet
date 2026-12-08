import type { JsonObject } from "@snipet/shared";
import type { LLMModel } from "@snipet/shared/core";
import type { LlmConnection as LlmConnectionContract } from "@snipet/shared";
import { env } from "#src/env.js";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { TenantEntity } from "#src/common/tenant/tenant-entity.js";
import { AfterLoad, Column, Entity } from "typeorm";

/** The MANAGED_LLMS entry for an llm; undefined once the platform stops offering it. */
export function managedLlmOf(llmKey: string) {
  return env.MANAGED_LLMS.find((managed) => managed.llmKey === llmKey);
}

@Entity("llm_connections")
export class LlmConnection extends TenantEntity implements LlmConnectionContract {
  @Column({ length: 255 })
  name: string;

  @Column({ length: 255 })
  llmKey: string;

  /** Empty for a managed connection: the platform's config is put in on load, never stored. */
  @Column({ type: "text", transformer: sealConfig })
  config: JsonObject;

  @Column({ default: false })
  enabled: boolean;

  /** Provided and paid for by the platform (MANAGED_LLMS): the tenant can't edit it, and it spends the plan's managedCreditsUsd. */
  @Column({ default: false })
  managed: boolean;

  /** What the models driver listed on the last sync. Only loaded on request: it would weigh down every listing. */
  @Column({ type: "jsonb", default: [], select: false })
  models: LLMModel[];

  @Column({ type: "timestamptz", nullable: true })
  lastSyncedAt: Date | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  lastSyncedError: string | null;

  /** Gives a managed connection the platform's config, so sync and runs use it like any other. */
  @AfterLoad()
  loadManagedConfig() {
    if (this.managed) this.config = managedLlmOf(this.llmKey)?.config ?? {};
  }
}
