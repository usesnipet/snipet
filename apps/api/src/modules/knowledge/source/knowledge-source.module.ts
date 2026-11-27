import { KnowledgeSourceDriversModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../vector/knowledge-vector.module.js";

import { KnowledgeSourceService } from "./knowledge-source.service.js";
import { KnowledgeSyncService } from "./knowledge-sync.service.js";

/** A base's sources and their sync into documents. */
@Module({
  imports: [KnowledgeSourceDriversModule, KnowledgeVectorModule, StorageModule],
  providers: [KnowledgeSourceService, KnowledgeSyncService],
  exports: [KnowledgeSourceService, KnowledgeSyncService],
})
export class KnowledgeSourceModule {}
