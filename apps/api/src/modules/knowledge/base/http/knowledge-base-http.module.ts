import { Module } from "@nestjs/common";

import { KnowledgeBaseModule } from "../knowledge-base.module.js";

import { KnowledgeBaseController } from "./knowledge-base.controller.js";

@Module({
  imports: [KnowledgeBaseModule],
  controllers: [KnowledgeBaseController],
})
export class KnowledgeBaseHttpModule {}
