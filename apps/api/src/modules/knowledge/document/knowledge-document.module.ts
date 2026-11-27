import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../vector/knowledge-vector.module.js";

import { KnowledgeDocumentService } from "./knowledge-document.service.js";
import { KnowledgeIngestionService } from "./knowledge-ingestion.service.js";

/** A source's documents and their indexing into the vector store. */
@Module({
  imports: [KnowledgeSourceDriversModule, KnowledgeVectorModule, LlmConnectionModule, StorageModule],
  providers: [KnowledgeDocumentService, KnowledgeIngestionService],
  exports: [KnowledgeDocumentService, KnowledgeIngestionService],
})
export class KnowledgeDocumentModule {}
