import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { AgentEntity } from "../agent/agent.entity.js";
import { EndUserEntity } from "../end-user/end-user.entity.js";
import { UserEntity } from "../user/user.entity.js";

/**
 * A fixed memory of one agent: the agent's own (no user), or the one it keeps
 * of a panel user or an app's end user. Owner columns rather than a key
 * string, so deleting the agent, user or end user deletes its memory too.
 */
@Entity("memory_profiles")
@Check("CHK_memory_profiles_owner", `num_nonnulls("userId", "endUserId") <= 1`)
// Partial: a unique (agentId, userId) can't cover the agent's own row, NULLs never conflict.
@Index("UQ_memory_profiles_agent", ["agentId"], { unique: true, where: `"userId" IS NULL AND "endUserId" IS NULL` })
@Index("UQ_memory_profiles_user", ["agentId", "userId"], { unique: true })
@Index("UQ_memory_profiles_end_user", ["agentId", "endUserId"], { unique: true })
export class MemoryProfileEntity extends TenantOwnedEntity {
  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: UserEntity;

  @Index()
  @Column({ type: "uuid", nullable: true })
  endUserId: string | null;

  @ManyToOne(() => EndUserEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "endUserId" })
  endUser?: EndUserEntity;

  @Column({ type: "text" })
  content: string;
}
