import { PluginDriversModule } from "#src/drivers/plugin/plugin.module.js";
import { Module } from "@nestjs/common";

import { PluginConnectionTokenModule } from "./plugin-connection-token.module.js";
import { PluginConnectionController } from "./plugin-connection.controller.js";
import { OAuthController } from "./plugin-connection.oauth.controller.js";
import { PluginConnectionOAuthService } from "./plugin-connection.oauth.service.js";
import { PluginConnectionService } from "./plugin-connection.service.js";
import { PluginConnectionSyncService } from "./sync/plugin-connection-sync.service.js";

@Module({
  imports: [PluginDriversModule, PluginConnectionTokenModule],
  controllers: [PluginConnectionController, OAuthController],
  providers: [PluginConnectionService, PluginConnectionOAuthService, PluginConnectionSyncService],
  exports: [PluginConnectionService],
})
export class PluginConnectionModule {}
