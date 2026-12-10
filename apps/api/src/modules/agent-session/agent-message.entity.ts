import type { LLMMessagePart, LLMRole } from "@snipet/shared/core";
import type { AgentMessage } from "@snipet/shared";
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from "typeorm";

import { TenantColumn } from "#src/common/tenant/tenant-owned-entity.js";

import { AgentRunEntity } from "../agent-run/agent-run.entity.js";

import { AgentSessionEntity } from "./agent-session.entity.js";

@Entity("agent_messages")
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

  @Column({ type: "varchar", length: 32 })
  role: LLMRole;

  @Column({ type: "jsonb" })
  parts: LLMMessagePart[];

  @Column({ type: "varchar", length: 255, nullable: true })
  model: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
