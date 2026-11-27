import { StorageModule } from "#src/infra/storage/storage.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeVectorModule } from "../vector/knowledge-vector.module.js";

import { KnowledgeBaseService } from "./knowledge-base.service.js";
import { KnowledgeSearchService } from "./knowledge-search.service.js";

/** Knowledge bases and the search over them. */
@Module({
  imports: [KnowledgeVectorModule, LlmConnectionModule, StorageModule],
  providers: [KnowledgeBaseService, KnowledgeSearchService],
  exports: [KnowledgeBaseService, KnowledgeSearchService],
})
export class KnowledgeBaseModule {}
