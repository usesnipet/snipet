import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeSourceSyncWorker } from "./knowledge-source-sync.worker.js";

/** The source sync loops and their schedule. Only the worker root imports it. */
@Module({
  imports: [KnowledgeSourceDriversModule],
  providers: [KnowledgeSourceSyncWorker],
})
export class KnowledgeSourceWorkerModule {}
