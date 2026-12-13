import type { JsonObject, KnowledgeSource } from "@snipet/shared";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { KnowledgeSourceStatus } from "@snipet/shared";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeBaseEntity } from "../base/knowledge-base.entity.js";

@Entity("knowledge_sources")
export class KnowledgeSourceEntity extends TenantOwnedEntity implements KnowledgeSource {
  @Column({ type: "uuid" })
  knowledgeBaseId: string;

  @ManyToOne(() => KnowledgeBaseEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "knowledgeBaseId" })
  knowledgeBase?: KnowledgeBaseEntity;

  @Column({ length: 255 })
  name: string;

  @Column({ length: 255 })
  driver: string;

  /** Sealed whole, like connection configs: it holds the source's credentials. */
  @Column({ type: "text", transformer: sealConfig })
  config: JsonObject;

  @Column({ default: true })
  enabled: boolean;

  /** The transitions and who makes each are on KnowledgeSourceStatus. */
  @Column({ type: "varchar", length: 20, default: KnowledgeSourceStatus.PENDING })
  status: KnowledgeSourceStatus;

  /** When the last sync ended, synced or failed. */
  @Column({ type: "timestamptz", nullable: true })
  lastSyncedAt: Date | null;

  @Column({ type: "text", nullable: true })
  lastSyncedError: string | null;

  /** Renewed by the worker holding it; a stale one in a working status was left by a dead worker. */
  @Column({ type: "timestamptz", nullable: true, select: false })
  heartbeatAt?: Date | null;
}
