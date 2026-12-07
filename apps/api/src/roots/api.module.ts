import { AuthGuard } from "#src/common/guards/auth.guard.js";
import { CloudTenantPolicy } from "#src/ee/tenant/cloud-tenant.policy.js";
import { EeModule } from "#src/ee/ee.module.js";
import { env } from "#src/env.js";
import { ApiKeyStrategy } from "#src/common/guards/strategies/api-key.strategy.js";
import { AppTokenStrategy } from "#src/common/guards/strategies/app-token.strategy.js";
import { UserStrategy } from "#src/common/guards/strategies/user.strategy.js";
import { RateLimitModule } from "#src/common/rate-limit/rate-limit.js";
import { AgentRunModule } from "#src/modules/agent-run/agent-run.module.js";
import { AgentModule } from "#src/modules/agent/agent.module.js";
import { ApiKeyModule } from "#src/modules/api-key/api-key.module.js";
import { AppsModule } from "#src/modules/app/app.module.js";
import { AuthModule } from "#src/modules/auth/auth.module.js";
import { FilesModule } from "#src/modules/files/files.module.js";
import { KnowledgeHttpModule } from "#src/modules/knowledge/knowledge-http.module.js";
import { LlmConnectionModule } from "#src/modules/llm-connection/llm-connection.module.js";
import { PluginConnectionModule } from "#src/modules/plugin-connection/plugin-connection.module.js";
import { SettingsModule } from "#src/modules/settings/settings.module.js";
import { SystemModule } from "#src/modules/system/system.module.js";
import { UsageModule } from "#src/modules/usage/usage.module.js";
import { TenantModule } from "#src/modules/tenant/tenant.module.js";
import { TenantPolicy } from "#src/modules/tenant/tenant.policy.js";
import { UserModule } from "#src/modules/user/user.module.js";
import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard } from "@nestjs/throttler";

import { sharedImports } from "./shared.imports.js";

const enterprise = Boolean(env.EE_LICENSE_KEY);

/** The edition's TenantPolicy, for every module: Enterprise's with a license key, else self-host's. */
@Global()
@Module({
  providers: [{ provide: TenantPolicy, useClass: enterprise ? CloudTenantPolicy : TenantPolicy }],
  exports: [TenantPolicy],
})
class TenantPolicyModule {}

/** The HTTP API: every module's routes, behind the auth guard and the rate limits. */
@Module({
  imports: [
    ...sharedImports,
    TenantPolicyModule,
    RateLimitModule,
    AgentModule,
    AgentRunModule,
    ApiKeyModule,
    AppsModule,
    AuthModule,
    FilesModule,
    KnowledgeHttpModule,
    LlmConnectionModule,
    PluginConnectionModule,
    SettingsModule,
    SystemModule,
    UsageModule,
    TenantModule,
    UserModule,
    // Enterprise features: only with a license key (see src/ee/LICENSE).
    ...(enterprise ? [EeModule] : []),
  ],
  // In this order: some throttlers track the caller AuthGuard sets.
  providers: [
    UserStrategy,
    ApiKeyStrategy,
    AppTokenStrategy,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class ApiModule {}
