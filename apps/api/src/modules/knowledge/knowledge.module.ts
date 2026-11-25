import { Module } from "@nestjs/common";

import { KnowledgeSourceModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";

import { LlmConnectionModule } from "../llm-connection/llm-connection.module.js";

import { KnowledgeBaseController } from "./controllers/knowledge-base.controller.js";
import { KnowledgeBaseService } from "./services/knowledge-base.service.js";
import { KnowledgeDocumentService } from "./services/knowledge-document.service.js";
import { KnowledgeIngestionService } from "./services/knowledge-ingestion.service.js";
import { KnowledgeIngestionWorker } from "./services/knowledge-ingestion.worker.js";
import { KnowledgeSourceController } from "./controllers/knowledge-source.controller.js";
import { KnowledgeSearchService } from "./services/knowledge-search.service.js";
import { KnowledgeSourceService } from "./services/knowledge-source.service.js";
import { KnowledgeSyncService } from "./services/knowledge-sync.service.js";
import { KnowledgeVectorStore } from "./services/knowledge-vector.store.js";

@Module({
  imports: [LlmConnectionModule, KnowledgeSourceModule, StorageModule],
  controllers: [KnowledgeBaseController, KnowledgeSourceController],
  providers: [
    KnowledgeBaseService,
    KnowledgeSourceService,
    KnowledgeDocumentService,
    KnowledgeVectorStore,
    KnowledgeIngestionService,
    KnowledgeIngestionWorker,
    KnowledgeSyncService,
    KnowledgeSearchService,
  ],
  exports: [KnowledgeBaseService, KnowledgeSearchService],
})
export class KnowledgeModule {}
