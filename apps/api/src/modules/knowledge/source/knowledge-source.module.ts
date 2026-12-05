import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../vector/knowledge-vector.module.js";

import { KnowledgeSourceService } from "./knowledge-source.service.js";

/** A base's sources; their sync is in the worker part. */
@Module({
  imports: [KnowledgeSourceDriversModule, KnowledgeVectorModule, StorageModule],
  providers: [KnowledgeSourceService],
  exports: [KnowledgeSourceService],
})
export class KnowledgeSourceModule {}
