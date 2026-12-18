import { Injectable } from "@nestjs/common";
import { Plan } from "@snipet/shared";

import type { AppContext } from "#src/common/context/app-context.js";

/**
 * Which plan's limits a tenant is held to. This one is self-host's: always
 * SelfHost, so nothing is limited. Enterprise provides its own in place of it,
 * reading the tenant's plan (see edition/edition.module.ts).
 */
@Injectable()
export class QuotaPolicy {
  planOf(_ctx: AppContext): Promise<Plan> {
    return Promise.resolve(Plan.SelfHost);
  }
}
