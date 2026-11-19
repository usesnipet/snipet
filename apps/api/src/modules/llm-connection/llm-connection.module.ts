import { Module } from "@nestjs/common";

import { LLMModule } from "#src/drivers/llm/llm.module.js";

import { LlmConnectionController } from "./llm-connection.controller.js";
import { LlmConnectionService } from "./llm-connection.service.js";
import { LlmConnectionSyncService } from "./sync/llm-connection-sync.service.js";

@Module({
  imports: [LLMModule],
  controllers: [LlmConnectionController],
  providers: [LlmConnectionService, LlmConnectionSyncService],
  exports: [LlmConnectionService, LLMModule],
})
export class LlmConnectionModule {}
