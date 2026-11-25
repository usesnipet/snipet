import { Module } from "@nestjs/common";

import { KnowledgeSourceModule } from "#src/drivers/knowledge-source/knowledge-source.module.js";

import { LlmConnectionModule } from "../llm-connection/llm-connection.module.js";

import { KnowledgeBaseController } from "./controllers/knowledge-base.controller.js";
import { KnowledgeBaseService } from "./services/knowledge-base.service.js";
import { KnowledgeDocumentService } from "./services/knowledge-document.service.js";
import { KnowledgeIngestionService } from "./services/knowledge-ingestion.service.js";
import { KnowledgeIngestionWorker } from "./services/knowledge-ingestion.worker.js";
import { KnowledgeSourceController } from "./controllers/knowledge-source.controller.js";
import { KnowledgeSourceService } from "./services/knowledge-source.service.js";
import { KnowledgeVectorStore } from "./services/knowledge-vector.store.js";

@Module({
  imports: [LlmConnectionModule, KnowledgeSourceModule],
  controllers: [KnowledgeBaseController, KnowledgeSourceController],
  providers: [
    KnowledgeBaseService,
    KnowledgeSourceService,
    KnowledgeDocumentService,
    KnowledgeVectorStore,
    KnowledgeIngestionService,
    KnowledgeIngestionWorker,
  ],
  exports: [KnowledgeBaseService],
})
export class KnowledgeModule {}
