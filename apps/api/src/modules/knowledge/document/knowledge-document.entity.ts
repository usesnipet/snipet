import type { KnowledgeDocument as KnowledgeDocumentContract } from "@snipet/shared";
import { TenantEntity } from "#src/common/tenant/tenant-entity.js";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeBase } from "../base/knowledge-base.entity.js";
import { KnowledgeSource } from "../source/knowledge-source.entity.js";

/** A document of a source; its chunks and vectors are points in the base's Qdrant collection. */
@Entity("knowledge_documents")
@Index(["sourceId", "externalId"], { unique: true })
@Index(["status", "updatedAt"])
export class KnowledgeDocument extends TenantEntity implements KnowledgeDocumentContract {
  /** Copied from the source, so a base's documents are listed without a join. */
  @Index()
  @Column({ type: "uuid" })
  knowledgeBaseId: string;

  @ManyToOne(() => KnowledgeBase, { onDelete: "CASCADE" })
  @JoinColumn({ name: "knowledgeBaseId" })
  knowledgeBase?: KnowledgeBase;

  @Column({ type: "uuid" })
  sourceId: string;

  @ManyToOne(() => KnowledgeSource, { onDelete: "CASCADE" })
  @JoinColumn({ name: "sourceId" })
  source?: KnowledgeSource;

  @Column({ type: "text" })
  externalId: string;

  @Column({ type: "text" })
  version: string;

  @Column({ type: "text" })
  title: string;

  @Column({ type: "text", nullable: true })
  url: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  mimeType: string | null;

  @Column({ type: "varchar", length: 20, default: KnowledgeDocumentStatus.PENDING })
  status: KnowledgeDocumentStatus;

  @Column({ type: "text", nullable: true })
  error: string | null;

  @Column({ type: "int", default: 0 })
  attempts: number;

  @Column({ type: "timestamptz", nullable: true })
  indexedAt: Date | null;

  /** Chunks the last extraction gave; null until it is done, so a processing document is still extracting. */
  @Column({ type: "int", nullable: true })
  chunksTotal: number | null;

  /** Of chunksTotal, how many are embedded so far: the indexing's progress. */
  @Column({ type: "int", default: 0 })
  chunksEmbedded: number;

  /** When a complete listing of the source last had it; a listing without it means it's gone. */
  @Column({ type: "timestamptz", nullable: true, select: false })
  seenAt?: Date | null;
}
