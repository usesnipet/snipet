import type { UsageRecord } from "@snipet/shared";
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

import { TenantColumn } from "#src/common/tenant/tenant-owned-entity.js";
import { numericTransformer } from "#src/infra/database/numeric-transformer.js";

/** Ids are plain columns, not foreign keys: deleting an agent or session keeps its usage. */
@Entity("usage_records")
@Index(["agentId", "createdAt"])
@Index("IDX_usage_records_tenant_created", ["tenantId", "createdAt"])
export class UsageRecordEntity implements UsageRecord {
  @TenantColumn()
  tenantId: string;

  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "uuid" })
  agentId: string;

  @Column({ type: "uuid" })
  sessionId: string;

  /** Indexed: the usage page loads a day's runs by their ids. */
  @Index("IDX_usage_records_runId")
  @Column({ type: "uuid" })
  runId: string;

  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @Column({ type: "uuid", nullable: true })
  appId: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  externalUserId: string | null;

  @Column({ type: "uuid" })
  connectionId: string;

  @Column({ type: "varchar", length: 255 })
  model: string;

  @Column({ type: "int" })
  inputTokens: number;

  @Column({ type: "int" })
  outputTokens: number;

  @Column({ type: "int", default: 0 })
  cachedInputTokens: number;

  @Column({ type: "numeric", precision: 12, scale: 6, nullable: true, transformer: numericTransformer })
  inputPrice: number | null;

  @Column({ type: "numeric", precision: 12, scale: 6, nullable: true, transformer: numericTransformer })
  outputPrice: number | null;

  @Column({ type: "numeric", precision: 12, scale: 6, nullable: true, transformer: numericTransformer })
  cachedInputPrice: number | null;

  @Index()
  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
