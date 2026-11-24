import type { KnowledgeBase as KnowledgeBaseContract } from "@snipet/shared";
import { BaseEntity } from "@snipet/server-common";
import { Column, Entity, JoinColumn, ManyToOne } from "typeorm";

import { LlmConnection } from "../../llm-connection/llm-connection.entity.js";

/** Its chunks and vectors live in the Qdrant collection `kb_<id>`. */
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

  /** Set with the collection, once the model is first called. */
  @Column({ type: "int", nullable: true })
  dimensions: number | null;
}
