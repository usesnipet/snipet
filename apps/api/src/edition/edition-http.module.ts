import { EeModule } from "#src/ee/ee.module.js";
import { Module } from "@nestjs/common";

import { enterprise } from "./edition.module.js";

/** The edition's own routes: Enterprise's with a license key (see src/ee/LICENSE), none for self-host. Only the API root imports it. */
@Module({
  imports: enterprise ? [EeModule] : [],
})
export class EditionHttpModule {}
