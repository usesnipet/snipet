import { Module } from "@nestjs/common";

import { LlmConnectionModule } from "../llm-connection/llm-connection.module.js";

import { KnowledgeBaseController } from "./controllers/knowledge-base.controller.js";
import { KnowledgeBaseService } from "./services/knowledge-base.service.js";
import { KnowledgeDocumentService } from "./services/knowledge-document.service.js";
import { KnowledgeSourceController } from "./controllers/knowledge-source.controller.js";
import { KnowledgeSourceService } from "./services/knowledge-source.service.js";
import { KnowledgeVectorStore } from "./services/knowledge-vector.store.js";

@Module({
  imports: [LlmConnectionModule],
  controllers: [KnowledgeBaseController, KnowledgeSourceController],
  providers: [KnowledgeBaseService, KnowledgeSourceService, KnowledgeDocumentService, KnowledgeVectorStore],
  exports: [KnowledgeBaseService],
})
export class KnowledgeModule {}
