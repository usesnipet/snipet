import { Module } from "@nestjs/common";

import { UsageController } from "./usage.controller.js";
import { UsageService } from "./usage.service.js";

/** The LLM usage ledger: runs write it through the core's UsageStore, priced by ModelPricesService; admins read its report here. */
@Module({
  controllers: [UsageController],
  providers: [UsageService],
})
export class UsageModule {}
