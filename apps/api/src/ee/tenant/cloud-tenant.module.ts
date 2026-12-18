import { MailModule } from "#src/infra/mail/mail.module.js";
import { AuthModule } from "#src/modules/auth/auth.module.js";
import { FilesModule } from "#src/modules/files/files.module.js";
import { KnowledgeBaseModule } from "#src/modules/knowledge/base/knowledge-base.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { TenantModule } from "#src/modules/tenant/tenant.module.js";
import { UserModule } from "#src/modules/user/user.module.js";
import { Module } from "@nestjs/common";

import { LinkTokenModule } from "../link-token/link-token.module.js";

import { CloudTenantController } from "./cloud-tenant.controller.js";
import { CloudTenantService } from "./cloud-tenant.service.js";

/** A user's tenants: create, rename, delete, switch, leave, invite. Its CloudTenantPolicy is picked by EditionModule. */
@Module({
  imports: [
    AuthModule,
    FilesModule,
    KnowledgeBaseModule,
    LlmConnectionModule,
    LinkTokenModule,
    MailModule,
    TenantModule,
    UserModule,
  ],
  controllers: [CloudTenantController],
  providers: [CloudTenantService],
  exports: [CloudTenantService],
})
export class CloudTenantModule {}
