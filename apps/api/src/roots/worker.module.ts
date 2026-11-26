import { KnowledgeWorkerModule } from "#src/modules/knowledge/worker/knowledge-worker.module.js";
import { Module } from "@nestjs/common";

import { sharedImports } from "./shared.imports.js";

/** The background process*/
@Module({
  imports: [...sharedImports, KnowledgeWorkerModule],
})
export class WorkerModule {}
