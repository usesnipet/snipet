import type { KnowledgeDocument } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { numericTransformer } from "#src/infra/database/numeric-transformer.js";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeBaseEntity } from "../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../source/knowledge-source.entity.js";

/** A document of a source; its chunks and vectors are points in the base's Qdrant collection. */
@Entity("knowledge_documents")
@Index(["sourceId", "externalId"], { unique: true })
@Index(["status", "updatedAt"])
export class KnowledgeDocumentEntity extends TenantOwnedEntity implements KnowledgeDocument {
  /** Copied from the source, so a base's documents are listed without a join. */
  @Index()
  @Column({ type: "uuid" })
  knowledgeBaseId: string;

  @ManyToOne(() => KnowledgeBaseEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "knowledgeBaseId" })
  knowledgeBase?: KnowledgeBaseEntity;

  @Column({ type: "uuid" })
  sourceId: string;

  @ManyToOne(() => KnowledgeSourceEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "sourceId" })
  source?: KnowledgeSourceEntity;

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

  /** In bytes, as the source listed it; null when it doesn't say. A bigint: sources hold files past 2 GB. */
  @Column({ type: "bigint", nullable: true, transformer: numericTransformer })
  size: number | null;

  @Column({ type: "varchar", length: 20, default: KnowledgeDocumentStatus.PENDING })
  status: KnowledgeDocumentStatus;

  @Column({ type: "text", nullable: true })
  error: string | null;

  @Column({ type: "int", default: 0 })
  attempts: number;

  @Column({ type: "timestamptz", nullable: true })
  indexedAt: Date | null;

  /** Chunks the last extraction gave; null until the document is first extracted. */
  @Column({ type: "int", nullable: true })
  chunksTotal: number | null;

  /** Of chunksTotal, how many are embedded so far: the indexing's progress. */
  @Column({ type: "int", default: 0 })
  chunksEmbedded: number;

  /** When a complete listing of the source last had it; a listing without it means it's gone. */
  @Column({ type: "timestamptz", nullable: true, select: false })
  seenAt?: Date | null;

  /** Renewed by the worker holding it; a stale one in a working status was left by a dead worker. */
  @Column({ type: "timestamptz", nullable: true, select: false })
  heartbeatAt?: Date | null;
}
