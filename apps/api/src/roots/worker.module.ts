import { KnowledgeWorkerModule } from "#src/modules/knowledge/knowledge-worker.module.js";
import { Module } from "@nestjs/common";

import { EditionModule } from "./edition.module.js";
import { sharedImports } from "./shared.imports.js";

/** The background process*/
@Module({
  imports: [...sharedImports, EditionModule, KnowledgeWorkerModule],
})
export class WorkerModule {}
