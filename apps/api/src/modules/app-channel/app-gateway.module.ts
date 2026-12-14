import { Module } from "@nestjs/common";

import { AppChannelModule } from "./app-channel.module.js";
import { AppGatewayService } from "./app-gateway.service.js";
import { AppsModule } from "../app/app.module.js";

/** The connections to chat platforms without webhooks; for exactly one process (see AppGatewayService). */
@Module({
  imports: [AppsModule, AppChannelModule],
  providers: [AppGatewayService],
})
export class AppGatewayModule {}
