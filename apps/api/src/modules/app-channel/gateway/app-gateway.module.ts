import { Module } from "@nestjs/common";

import { AppsModule } from "../../app/app.module.js";
import { AppChannelModule } from "../app-channel.module.js";

import { AppGatewayService } from "./app-gateway.service.js";

/** The connections to chat platforms without webhooks; for exactly one process (see AppGatewayService). */
@Module({
  imports: [AppsModule, AppChannelModule],
  providers: [AppGatewayService],
})
export class AppGatewayModule {}
