import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../../vector/knowledge-vector.module.js";

import { KnowledgeDocumentIndexWorker } from "./knowledge-document-index.worker.js";

/** The document indexing loops and the orphan cleanup. Only the worker root imports it. */
@Module({
  imports: [KnowledgeSourceDriversModule, KnowledgeVectorModule, LlmConnectionModule],
  providers: [KnowledgeDocumentIndexWorker],
})
export class KnowledgeDocumentWorkerModule {}
