import type { AgentRunStatus } from "@snipet/shared";
import type { AgentRun } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { AgentSessionEntity } from "../agent-session/agent-session.entity.js";

@Entity("agent_runs")
@Index(["sessionId"], { unique: true, where: `"status" = 'running'` })
// For counting a tenant's runs this month (QuotaService).
@Index("IDX_agent_runs_tenant_created", ["tenantId", "createdAt"])
export class AgentRunEntity extends TenantOwnedEntity implements AgentRun {
  @Index()
  @Column({ type: "uuid" })
  sessionId: string;

  @ManyToOne(() => AgentSessionEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "sessionId" })
  session?: AgentSessionEntity;

  @Index()
  @Column({ type: "varchar", length: 32 })
  status: AgentRunStatus;

  @Column({ type: "text", nullable: true })
  error: string | null;

  @Column({ type: "int", default: 0 })
  turns: number;

  @Column({ type: "timestamptz", nullable: true })
  finishedAt: Date | null;
}
