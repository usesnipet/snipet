import type { KnowledgeBase as KnowledgeBaseContract } from "@snipet/shared";
import { BaseEntity } from "@snipet/server-common";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { LlmConnection } from "../../llm-connection/llm-connection.entity.js";

@Entity("knowledge_bases")
export class KnowledgeBase extends BaseEntity implements KnowledgeBaseContract {
  @Column({ length: 255 })
  name: string;

  @Column({ type: "text", default: "" })
  description: string;

  /** Restricted: deleting the connection would leave the base unable to search. */
  @Column({ type: "uuid" })
  llmConnectionId: string;

  @ManyToOne(() => LlmConnection, { onDelete: "RESTRICT" })
  @JoinColumn({ name: "llmConnectionId" })
  llmConnection?: LlmConnection;

  @Column({ length: 255 })
  embeddingModel: string;

  /** Sent to the provider on every call; null keeps the model's own size. */
  @Column({ type: "int", nullable: true })
  embeddingDimensions: number | null;

  /** The vectors' size, which picks the Qdrant collection. */
  @Column({ type: "int" })
  dimensions: number;
}
