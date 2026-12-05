import { Module } from "@nestjs/common";

import { KnowledgeDocumentWorkerModule } from "./document/worker/knowledge-document-worker.module.js";
import { KnowledgeSourceWorkerModule } from "./source/worker/knowledge-source-worker.module.js";

/** The knowledge jobs: source sync, document indexing and the orphan cleanup. Only the worker root imports it. */
@Module({
  imports: [KnowledgeSourceWorkerModule, KnowledgeDocumentWorkerModule],
})
export class KnowledgeWorkerModule {}
