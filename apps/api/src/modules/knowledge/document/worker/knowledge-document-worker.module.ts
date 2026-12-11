import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../../vector/knowledge-vector.module.js";

import { KnowledgeDocumentCleanupWorker } from "./knowledge-document-cleanup.worker.js";
import { KnowledgeDocumentEmbedWorker } from "./knowledge-document-embed.worker.js";
import { KnowledgeDocumentExtractWorker } from "./knowledge-document-extract.worker.js";

/** The document indexing stages, the purge and the orphan cleanup. Only the worker root imports it. */
@Module({
  imports: [KnowledgeSourceDriversModule, KnowledgeVectorModule, LlmConnectionModule],
  providers: [KnowledgeDocumentExtractWorker, KnowledgeDocumentEmbedWorker, KnowledgeDocumentCleanupWorker],
})
export class KnowledgeDocumentWorkerModule {}
