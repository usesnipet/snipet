import type { JsonObject, KnowledgeSource as KnowledgeSourceContract } from "@snipet/shared";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { BaseEntity } from "@snipet/server-common";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeBase } from "../base/knowledge-base.entity.js";

@Entity("knowledge_sources")
export class KnowledgeSource extends BaseEntity implements KnowledgeSourceContract {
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

  /** Where the last sync stopped in the source's change feed; null lists everything. */
  @Column({ type: "text", nullable: true, select: false })
  cursor: string | null;

  /** Set by the API to ask for a sync; the worker clears it when the sync starts. */
  @Column({ type: "timestamptz", nullable: true })
  syncRequestedAt: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  lastSyncedAt: Date | null;

  @Column({ type: "text", nullable: true })
  lastSyncedError: string | null;
}
