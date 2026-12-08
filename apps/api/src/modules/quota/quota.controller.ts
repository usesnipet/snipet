import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";
import { Controller, Get } from "@nestjs/common";
import { Ctx } from "@snipet/server-common";

import { QuotaService } from "./quota.service.js";

import type { AppContext } from "#src/common/context/app-context.js";

/** Any member sees the plan, its limits and the tenant's usage. */
@Private(UserAuth())
@Controller("quota")
export class QuotaController {
  constructor(private readonly quotaService: QuotaService) {}

  @Get()
  quota(@Ctx() ctx: AppContext) {
    return this.quotaService.quota(ctx);
  }
}
