import type { AgentSession } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { AgentEntity } from "../agent/agent.entity.js";
import { AppEntity } from "../app/app.entity.js";
import { UserEntity } from "../user/user.entity.js";

@Entity("agent_sessions")
@Index(["appId", "externalUserId"])
@Check("CHK_agent_sessions_owner", `("userId" IS NULL) <> ("appId" IS NULL)`)
@Check("CHK_agent_sessions_external_user", `"externalUserId" IS NULL OR "appId" IS NOT NULL`)
export class AgentSessionEntity extends TenantOwnedEntity implements AgentSession {
  @Index()
  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @Index()
  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: UserEntity;

  @Column({ type: "uuid", nullable: true })
  appId: string | null;

  @ManyToOne(() => AppEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: AppEntity;

  @Column({ type: "varchar", length: 255, nullable: true })
  externalUserId: string | null;

  @Column({ length: 255 })
  title: string;
}
