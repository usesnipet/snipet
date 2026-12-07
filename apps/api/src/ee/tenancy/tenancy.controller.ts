import { AccountAuth, Private, UserAuth } from "#src/common/decorators/auth.decorator.js";
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Ctx, ZodPipe } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { createTenantSchema, inviteMemberSchema, linkTokenSchema } from "@snipet/shared/ee";

import { TenancyService } from "./tenancy.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { CreateTenant, InviteMember, LinkToken } from "@snipet/shared/ee";

/** The caller's tenants. Most routes work before the caller is in any tenant, as during onboarding. */
@Private(AccountAuth())
@Controller("tenants")
export class TenancyController {
  constructor(private readonly tenancyService: TenancyService) {}

  @Get()
  mine(@Ctx() ctx: AppContext) {
    return this.tenancyService.mine(ctx);
  }

  @Post()
  create(@Ctx() ctx: AppContext, @Body(new ZodPipe(createTenantSchema)) dto: CreateTenant) {
    return this.tenancyService.create(ctx, dto.name);
  }

  /** A session in another of the caller's tenants. */
  @Post(":id/session")
  @HttpCode(200)
  switch(@Ctx() ctx: AppContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.tenancyService.switch(ctx, id);
  }

  @Delete(":id/membership")
  @HttpCode(204)
  leave(@Ctx() ctx: AppContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.tenancyService.leave(ctx, id);
  }

  @Private(UserAuth(Role.Admin))
  @Post("invites")
  @HttpCode(204)
  invite(@Ctx() ctx: AppContext, @Body(new ZodPipe(inviteMemberSchema)) dto: InviteMember) {
    return this.tenancyService.invite(ctx, dto);
  }

  @Post("invites/accept")
  @HttpCode(200)
  accept(@Ctx() ctx: AppContext, @Body(new ZodPipe(linkTokenSchema)) dto: LinkToken) {
    return this.tenancyService.accept(ctx, dto.token);
  }
}
