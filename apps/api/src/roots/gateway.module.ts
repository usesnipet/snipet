import { AppGatewayModule } from "#src/modules/app-channel/app-gateway.module.js";
import { Module } from "@nestjs/common";

import { EditionModule } from "./edition.module.js";
import { sharedImports } from "./shared.imports.js";

/** The gateway process: keeps chat platforms' connections open and answers their messages. No HTTP server. */
@Module({
  imports: [...sharedImports, EditionModule, AppGatewayModule],
})
export class GatewayModule {}
