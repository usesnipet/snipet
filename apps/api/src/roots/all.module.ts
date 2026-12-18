import { AppGatewayModule } from "#src/modules/app-channel/gateway/app-gateway.module.js";
import { Module } from "@nestjs/common";

import { ApiModule } from "./api.module.js";

/**
 * ROLE=all: the API and the gateway in one process. The worker isn't here:
 * main.ts runs its root in a child process, so indexing never blocks the API.
 */
@Module({
  imports: [ApiModule, AppGatewayModule],
})
export class AllModule {}
