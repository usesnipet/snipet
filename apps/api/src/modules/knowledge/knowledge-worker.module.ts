import { Module } from "@nestjs/common";

import { KnowledgeModule } from "./knowledge.module.js";
import { KnowledgeWorker } from "./worker/knowledge.worker.js";

/** The knowledge jobs: the ingestion and sync loops and the cleanup cron. Only the worker root imports it. */
@Module({
  imports: [KnowledgeModule],
  providers: [KnowledgeWorker],
})
export class KnowledgeWorkerModule {}
