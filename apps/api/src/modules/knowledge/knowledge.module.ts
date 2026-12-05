import { Module } from "@nestjs/common";

import { KnowledgeBaseModule } from "./base/knowledge-base.module.js";
import { KnowledgeDocumentModule } from "./document/knowledge-document.module.js";
import { KnowledgeSourceModule } from "./source/knowledge-source.module.js";

/** The knowledge domain, without controllers or jobs: what the http and worker parts and the core's stores build on. */
@Module({
  imports: [KnowledgeBaseModule, KnowledgeSourceModule, KnowledgeDocumentModule],
  exports: [KnowledgeBaseModule, KnowledgeSourceModule, KnowledgeDocumentModule],
})
export class KnowledgeModule {}
