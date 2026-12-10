import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { TenantEntity } from "#src/modules/tenant/tenant.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import type { Plan } from "@snipet/shared";

/** Each tenant is held to the plan stored on it. */
@Injectable()
export class CloudQuotaPolicy extends BaseService<AppContext> implements QuotaPolicy {
  constructor(manager: EntityManager) {
    super(manager);
  }

  async planOf(ctx: AppContext): Promise<Plan> {
    const { plan } = await this.repositoryOf(ctx, TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    return plan;
  }
}
