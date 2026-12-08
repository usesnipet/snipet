import type { JsonObject, KnowledgeSource as KnowledgeSourceContract } from "@snipet/shared";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { TenantEntity } from "#src/common/tenant/tenant-entity.js";
import { KnowledgeSourceStatus } from "@snipet/shared";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeBase } from "../base/knowledge-base.entity.js";

@Entity("knowledge_sources")
export class KnowledgeSource extends TenantEntity implements KnowledgeSourceContract {
  @Column({ type: "uuid" })
  knowledgeBaseId: string;

  @ManyToOne(() => KnowledgeBase, { onDelete: "CASCADE" })
  @JoinColumn({ name: "knowledgeBaseId" })
  knowledgeBase?: KnowledgeBase;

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
}
