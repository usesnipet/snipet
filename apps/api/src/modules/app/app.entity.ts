import type { App, JsonObject } from "@snipet/shared";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";

import { AgentEntity } from "../agent/agent.entity.js";

@Entity("apps")
export class AppEntity extends TenantOwnedEntity implements App {
  @Column({ length: 255 })
  name: string;

  @Column({ length: 255 })
  appKey: string;

  /** Null once the agent is deleted: the app answers nothing until another is picked. */
  @Index()
  @Column({ type: "uuid", nullable: true })
  agentId: string | null;

  @ManyToOne(() => AgentEntity, { onDelete: "SET NULL" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  /** The manifest's connection fields, sealed whole like plugin connections'. */
  @Column({ type: "text", transformer: sealConfig })
  config: JsonObject;
}
