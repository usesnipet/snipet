import { PluginDriversModule } from "#src/drivers/plugin/plugin.module.js";
import { Module } from "@nestjs/common";

import { PluginConnectionTokenService } from "./plugin-connection.token.service.js";

/** Connection tokens on their own, so the core's PluginConnectionStore can use them without importing the feature module. */
@Module({
  imports: [PluginDriversModule],
  providers: [PluginConnectionTokenService],
  exports: [PluginConnectionTokenService],
})
export class PluginConnectionTokenModule {}
