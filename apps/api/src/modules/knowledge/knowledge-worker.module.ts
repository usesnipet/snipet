import { Module } from "@nestjs/common";

import { KnowledgeModule } from "./knowledge.module.js";
import { KnowledgeSourceWorkerModule } from "./source/worker/knowledge-source-worker.module.js";
import { KnowledgeWorker } from "./worker/knowledge.worker.js";

/** The knowledge jobs: source sync, document indexing and the cleanup cron. Only the worker root imports it. */
@Module({
  imports: [KnowledgeModule, KnowledgeSourceWorkerModule],
  providers: [KnowledgeWorker],
})
export class KnowledgeWorkerModule {}
