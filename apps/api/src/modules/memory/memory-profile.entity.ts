import { TenantEntity } from "#src/common/tenant/tenant-entity.js";
import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { Agent } from "../agent/agent.entity.js";
import { App } from "../app/app.entity.js";
import { User } from "../user/user.entity.js";

/**
 * A fixed memory of one agent: the agent's own (no user), or the one it keeps
 * of a panel user or an app's end user. Owner columns rather than a key
 * string, so deleting the agent, user or app deletes its memory too.
 */
@Entity("memory_profiles")
@Check(
  "CHK_memory_profiles_owner",
  `num_nonnulls("userId", "appId") <= 1 AND ("appId" IS NULL) = ("externalUserId" IS NULL)`,
)
// Partial: a unique (agentId, userId) can't cover the agent's own row, NULLs never conflict.
@Index("UQ_memory_profiles_agent", ["agentId"], { unique: true, where: `"userId" IS NULL AND "appId" IS NULL` })
@Index("UQ_memory_profiles_user", ["agentId", "userId"], { unique: true })
@Index("UQ_memory_profiles_app_user", ["agentId", "appId", "externalUserId"], { unique: true })
export class MemoryProfile extends TenantEntity {
  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => Agent, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: Agent;

  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: User;

  @Column({ type: "uuid", nullable: true })
  appId: string | null;

  @ManyToOne(() => App, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: App;

  @Column({ type: "varchar", length: 255, nullable: true })
  externalUserId: string | null;

  @Column({ type: "text" })
  content: string;
}
