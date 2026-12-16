import type { LLMMessagePart, LLMRole } from "@snipet/shared/core";
import type { AgentMessage } from "@snipet/shared";
import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from "typeorm";

import { TenantColumn } from "#src/common/tenant/tenant-owned-entity.js";

import { AgentRunEntity } from "../agent-run/agent-run.entity.js";
import { EndUserEntity } from "../end-user/end-user.entity.js";
import { UserEntity } from "../user/user.entity.js";

import { AgentSessionEntity } from "./agent-session.entity.js";

@Entity("agent_messages")
@Check("CHK_agent_messages_author", `num_nonnulls("userId", "endUserId") <= 1`)
export class AgentMessageEntity implements AgentMessage {
  @TenantColumn()
  tenantId: string;

  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "uuid" })
  sessionId: string;

  @ManyToOne(() => AgentSessionEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "sessionId" })
  session?: AgentSessionEntity;

  @Index()
  @Column({ type: "uuid" })
  runId: string;

  @ManyToOne(() => AgentRunEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "runId" })
  run?: AgentRunEntity;

  /** The panel user who wrote it. No author at all: the agent's own, an app's own, or the author was deleted. */
  @Index()
  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: "SET NULL" })
  @JoinColumn({ name: "userId" })
  user?: UserEntity;

  /** The app's end user who wrote it. */
  @Index()
  @Column({ type: "uuid", nullable: true })
  endUserId: string | null;

  @ManyToOne(() => EndUserEntity, { onDelete: "SET NULL" })
  @JoinColumn({ name: "endUserId" })
  endUser?: EndUserEntity;

  @Column({ type: "varchar", length: 32 })
  role: LLMRole;

  @Column({ type: "jsonb" })
  parts: LLMMessagePart[];

  @Column({ type: "varchar", length: 255, nullable: true })
  model: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
