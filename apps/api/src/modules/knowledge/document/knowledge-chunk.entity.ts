import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { KnowledgeDocumentEntity } from "./knowledge-document.entity.js";

/**
 * A chunk of a document, staged between its extraction and its embedding:
 * written when the document is extracted, deleted once its points are stored
 * or it fails for good. The chunks searched live in Qdrant, not here.
 */
@Entity("knowledge_chunks")
@Index(["documentId", "position"], { unique: true })
export class KnowledgeChunkEntity extends TenantOwnedEntity {
  @Column({ type: "uuid" })
  documentId: string;

  @ManyToOne(() => KnowledgeDocumentEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "documentId" })
  document?: KnowledgeDocumentEntity;

  /** Its order within the document, from 0. */
  @Column({ type: "int" })
  position: number;

  @Column({ type: "text" })
  content: string;

  /** The headings above the chunk, joined with " > ". */
  @Column({ type: "text", nullable: true })
  heading: string | null;

  /** The first page the chunk is on, for formats that have pages. */
  @Column({ type: "int", nullable: true })
  page: number | null;
}
