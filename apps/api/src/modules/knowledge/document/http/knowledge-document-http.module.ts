import { Module } from "@nestjs/common";

import { KnowledgeBaseModule } from "../../base/knowledge-base.module.js";
import { KnowledgeDocumentModule } from "../knowledge-document.module.js";

import { KnowledgeDocumentController } from "./knowledge-document.controller.js";

@Module({
  imports: [KnowledgeDocumentModule, KnowledgeBaseModule],
  controllers: [KnowledgeDocumentController],
})
export class KnowledgeDocumentHttpModule {}
