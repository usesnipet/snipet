import { LLMDriversModule } from "#src/drivers/llm/llm.module.js";
import { ModelPricesModule } from "#src/modules/usage/model-prices.module.js";
import { Module } from "@nestjs/common";

import { LlmConnectionController } from "./llm-connection.controller.js";
import { LlmConnectionService } from "./llm-connection.service.js";
import { LlmConnectionSyncService } from "./sync/llm-connection-sync.service.js";

@Module({
  imports: [LLMDriversModule, ModelPricesModule],
  controllers: [LlmConnectionController],
  providers: [LlmConnectionService, LlmConnectionSyncService],
  exports: [LlmConnectionService, LLMDriversModule],
})
export class LlmConnectionModule {}
