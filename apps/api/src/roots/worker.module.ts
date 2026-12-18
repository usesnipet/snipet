import { EditionModule } from "#src/edition/edition.module.js";
import { KnowledgeWorkerModule } from "#src/modules/knowledge/knowledge-worker.module.js";
import { Module } from "@nestjs/common";

import { sharedImports } from "./shared.imports.js";

/** The worker process: knowledge sync and indexing. No HTTP server. */
@Module({
  imports: [...sharedImports, EditionModule, KnowledgeWorkerModule],
})
export class WorkerModule {}
