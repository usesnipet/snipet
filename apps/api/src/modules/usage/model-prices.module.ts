import { Module } from "@nestjs/common";

import { ModelPricesService } from "./model-prices.service.js";

/** Model prices on their own, so the core's UsageStore can price calls without importing the usage feature module. */
@Module({
  providers: [ModelPricesService],
  exports: [ModelPricesService],
})
export class ModelPricesModule {}
