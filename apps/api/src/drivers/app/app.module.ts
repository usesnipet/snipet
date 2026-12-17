import { AppDriverRegistry, AppManifestRegistry } from "#src/core/app/app.registry.js";
import { loadManifests } from "#src/infra/manifest/load-manifest.js";
import { Logger, Module } from "@nestjs/common";
import { appManifestSchema } from "@snipet/shared/core";
import { resolve } from "node:path";

import { BrowserClientDriver } from "./providers/browser/browser.client.js";
import { DiscordChannelDriver } from "./providers/discord/discord.channel.js";
import { TelegramChannelDriver } from "./providers/telegram/telegram.channel.js";

@Module({
  providers: [
    {
      provide: AppDriverRegistry,
      useFactory: () =>
        new AppDriverRegistry({
          channel: [new TelegramChannelDriver(), new DiscordChannelDriver(new Logger(DiscordChannelDriver.name))],
          client: [new BrowserClientDriver()],
        }),
    },
    {
      provide: AppManifestRegistry,
      useFactory: async (driverRegistry: AppDriverRegistry) => {
        const registry = new AppManifestRegistry(
          "app",
          loadManifests([resolve(import.meta.dirname, "./manifests")]),
          appManifestSchema,
          driverRegistry,
          new Logger("AppManifestRegistry"),
        );
        await registry.init();
        return registry;
      },
      inject: [AppDriverRegistry],
    },
  ],
  exports: [AppDriverRegistry, AppManifestRegistry],
})
export class AppDriversModule {}
