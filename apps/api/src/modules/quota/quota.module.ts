import { Module } from "@nestjs/common";

import { QuotaController } from "./quota.controller.js";

/** The plan route; QuotaService itself is global, from the root's EditionModule. */
@Module({
  controllers: [QuotaController],
})
export class QuotaModule {}
