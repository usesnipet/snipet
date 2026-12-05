import { Module } from "@nestjs/common";

import { KnowledgeBaseHttpModule } from "./base/http/knowledge-base-http.module.js";
import { KnowledgeDocumentHttpModule } from "./document/http/knowledge-document-http.module.js";
import { KnowledgeSourceHttpModule } from "./source/http/knowledge-source-http.module.js";

/** The knowledge routes. Only the API root imports it. */
@Module({
  imports: [KnowledgeBaseHttpModule, KnowledgeDocumentHttpModule, KnowledgeSourceHttpModule],
})
export class KnowledgeHttpModule {}
