import { AuthModule } from "#src/modules/auth/auth.module.js";
import { TenantModule } from "#src/modules/tenant/tenant.module.js";
import { UserModule } from "#src/modules/user/user.module.js";
import { Module } from "@nestjs/common";

import { AccountController } from "./account/account.controller.js";
import { AccountService } from "./account/account.service.js";
import { LinkTokens } from "./link-tokens.js";
import { MailService } from "./mail/mail.service.js";
import { TenancyController } from "./tenancy/tenancy.controller.js";
import { TenancyService } from "./tenancy/tenancy.service.js";

/**
 * Snipet Enterprise: everything under src/ee, licensed under ee/LICENSE, not
 * Apache. The API root loads it only with EE_LICENSE_KEY set. Core code never
 * imports from here (a lint rule enforces it): EE plugs into core through the
 * roots, adding its modules and choosing implementations of core's extension
 * points (CloudTenantPolicy for TenantPolicy).
 */
@Module({
  imports: [AuthModule, TenantModule, UserModule],
  controllers: [AccountController, TenancyController],
  providers: [AccountService, TenancyService, LinkTokens, MailService],
})
export class EeModule {}
