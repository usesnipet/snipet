import { Module } from "@nestjs/common";

import { KnowledgeDocumentModule } from "../../document/knowledge-document.module.js";
import { KnowledgeSourceModule } from "../knowledge-source.module.js";

import { KnowledgeSourceController } from "./knowledge-source.controller.js";

@Module({
  imports: [KnowledgeSourceModule, KnowledgeDocumentModule],
  controllers: [KnowledgeSourceController],
})
export class KnowledgeSourceHttpModule {}
