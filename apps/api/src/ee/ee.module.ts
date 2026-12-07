import { Module } from "@nestjs/common";

import { AccountModule } from "./account/account.module.js";
import { CloudTenantModule } from "./tenant/cloud-tenant.module.js";

/**
 * Snipet Enterprise: everything under src/ee, licensed under ee/LICENSE, not
 * Apache. The API root loads it only with EE_LICENSE_KEY set. Core code never
 * imports from here (a lint rule enforces it): EE plugs into core through the
 * roots, adding its modules and choosing implementations of core's extension
 * points (CloudTenantPolicy for TenantPolicy).
 */
@Module({
  imports: [AccountModule, CloudTenantModule],
})
export class EeModule {}
