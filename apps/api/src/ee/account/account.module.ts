import { MailModule } from "#src/infra/mail/mail.module.js";
import { AuthModule } from "#src/modules/auth/auth.module.js";
import { UserModule } from "#src/modules/user/user.module.js";
import { Module } from "@nestjs/common";

import { LinkTokenModule } from "../link-token/link-token.module.js";
import { CloudTenantModule } from "../tenant/cloud-tenant.module.js";

import { AccountController } from "./account.controller.js";
import { AccountService } from "./account.service.js";

/** Signup, email verification and change, password reset. */
@Module({
  imports: [AuthModule, CloudTenantModule, LinkTokenModule, MailModule, UserModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
