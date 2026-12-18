import { EditionModule } from "#src/edition/edition.module.js";
import { AppGatewayModule } from "#src/modules/app-channel/gateway/app-gateway.module.js";
import { Module } from "@nestjs/common";

import { sharedImports } from "./shared.imports.js";

/** The gateway process: keeps chat platforms' connections open and answers their messages. No HTTP server. */
@Module({
  imports: [...sharedImports, EditionModule, AppGatewayModule],
})
export class GatewayModule {}
