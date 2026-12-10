import { LicenseModule } from "#src/ee/license/license.module.js";
import { CloudQuotaPolicy } from "#src/ee/quota/cloud-quota.policy.js";
import { CloudTenantPolicy } from "#src/ee/tenant/cloud-tenant.policy.js";
import { env } from "#src/env.js";
import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { TenantPolicy } from "#src/modules/tenant/tenant.policy.js";
import { Global, Module } from "@nestjs/common";

/** Enterprise runs with a license key (see src/ee/LICENSE), which LicenseModule verifies offline at boot; without one, self-host. */
export const enterprise = Boolean(env.EE_LICENSE_KEY);

/** The edition's policies and the QuotaService on them, for every module of both roots: Enterprise's with a license key, else self-host's. */
@Global()
@Module({
  imports: enterprise ? [LicenseModule] : [],
  providers: [
    { provide: TenantPolicy, useClass: enterprise ? CloudTenantPolicy : TenantPolicy },
    { provide: QuotaPolicy, useClass: enterprise ? CloudQuotaPolicy : QuotaPolicy },
    QuotaService,
  ],
  exports: [TenantPolicy, QuotaPolicy, QuotaService],
})
export class EditionModule {}
