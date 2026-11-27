import { Module } from "@nestjs/common";

import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

/** The knowledge chunks in Qdrant, shared by bases, sources and documents. */
@Module({
  providers: [KnowledgeVectorStore],
  exports: [KnowledgeVectorStore],
})
export class KnowledgeVectorModule {}
