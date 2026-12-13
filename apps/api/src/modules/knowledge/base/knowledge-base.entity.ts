import type { KnowledgeBase } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { LlmConnectionEntity } from "../../llm-connection/llm-connection.entity.js";

@Entity("knowledge_bases")
export class KnowledgeBaseEntity extends TenantOwnedEntity implements KnowledgeBase {
  @Column({ length: 255 })
  name: string;

  @Column({ type: "text", default: "" })
  description: string;

  /** Restricted: deleting the connection would leave the base unable to search. */
  @Column({ type: "uuid" })
  llmConnectionId: string;

  @ManyToOne(() => LlmConnectionEntity, { onDelete: "RESTRICT" })
  @JoinColumn({ name: "llmConnectionId" })
  llmConnection?: LlmConnectionEntity;

  @Column({ length: 255 })
  embeddingModel: string;

  /** Sent to the provider on every call; null keeps the model's own size. */
  @Column({ type: "int", nullable: true })
  embeddingDimensions: number | null;

  /** The vectors' size, which picks the Qdrant collection. */
  @Column({ type: "int" })
  dimensions: number;

  /** Set by the API; the worker claims none of the base's pending documents while it is. */
  @Column({ default: false })
  indexingPaused: boolean;
}
