import { MailModule } from "#src/infra/mail/mail.module.js";
import { AuthModule } from "#src/modules/auth/auth.module.js";
import { TenantModule } from "#src/modules/tenant/tenant.module.js";
import { UserModule } from "#src/modules/user/user.module.js";
import { Module } from "@nestjs/common";

import { LinkTokenModule } from "../link-token/link-token.module.js";

import { CloudTenantController } from "./cloud-tenant.controller.js";
import { CloudTenantService } from "./cloud-tenant.service.js";

/** A user's tenants: create, switch, leave, invite. Its CloudTenantPolicy is picked by the API root. */
@Module({
  imports: [AuthModule, LinkTokenModule, MailModule, TenantModule, UserModule],
  controllers: [CloudTenantController],
  providers: [CloudTenantService],
  exports: [CloudTenantService],
})
export class CloudTenantModule {}
