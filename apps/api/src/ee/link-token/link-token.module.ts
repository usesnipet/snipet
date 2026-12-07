import { AuthModule } from "#src/modules/auth/auth.module.js";
import { Module } from "@nestjs/common";

import { LinkTokens } from "./link-tokens.js";

@Module({
  imports: [AuthModule],
  providers: [LinkTokens],
  exports: [LinkTokens],
})
export class LinkTokenModule {}
