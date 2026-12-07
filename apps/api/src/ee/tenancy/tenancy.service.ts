import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { AuthService } from "#src/modules/auth/auth.service.js";
import { TenantMember } from "#src/modules/tenant/tenant-member.entity.js";
import { TenantMemberService } from "#src/modules/tenant/tenant-member.service.js";
import { Tenant } from "#src/modules/tenant/tenant.entity.js";
import { UserService } from "#src/modules/user/user.service.js";
import { ForbiddenException, Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { LinkTokens } from "../link-tokens.js";
import { MailService } from "../mail/mail.service.js";

import type { AuthResponse } from "@snipet/shared";
import type { InviteMember, InvitePayload } from "@snipet/shared/ee";

const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** A user's tenants: creating one, switching between them, leaving, and invites. */
@Injectable()
export class TenancyService extends BaseService<AppContext> {
  constructor(
    manager: EntityManager,
    private readonly authService: AuthService,
    private readonly tenantMemberService: TenantMemberService,
    private readonly userService: UserService,
    private readonly linkTokens: LinkTokens,
    private readonly mailService: MailService,
  ) {
    super(manager);
  }

  /** The caller's memberships, with their tenants. */
  mine(ctx: AppContext): Promise<TenantMember[]> {
    return this.tenantMemberService.findByUser(ctx, ctx.user.id);
  }

  /**
   * Creates a tenant with the caller as its admin and signs them in to it.
   * ponytail: no cap on tenants per user; a QuotaPolicy limit goes here with billing.
   */
  async create(ctx: AppContext, name: string): Promise<AuthResponse> {
    const tenant = await this.transaction(ctx, async (ctx) => {
      const tenant = await this.repositoryOf(ctx, Tenant).save({ name });
      await this.repositoryOf(ctx.withTenant(tenant.id), TenantMember).insert({
        userId: ctx.user.id,
        role: Role.Admin,
      });
      return tenant;
    });
    return this.authService.signIn(ctx, ctx.user.id, tenant.id);
  }

  switch(ctx: AppContext, tenantId: string): Promise<AuthResponse> {
    return this.authService.signIn(ctx, ctx.user.id, tenantId);
  }

  /** The caller leaves `tenantId`; a refresh then signs them in to their next tenant, or none. */
  leave(ctx: AppContext, tenantId: string): Promise<void> {
    return this.tenantMemberService.leave(ctx.withTenant(tenantId));
  }

  /** Emails an invite to the request's tenant. Whoever opens it signs up or signs in with that email to join. */
  async invite(ctx: AppContext, { email, role }: InviteMember): Promise<void> {
    const tenant = await this.repositoryOf(ctx, Tenant).findOneByOrFail({ id: ctx.tenantId });
    const payload: InvitePayload = { tid: tenant.id, tenantName: tenant.name, email: email.toLowerCase(), role };
    const token = await this.linkTokens.sign("invite", payload, INVITE_TTL_SECONDS);
    const link = `${env.WEB_URL}/invite?token=${encodeURIComponent(token)}`;
    await this.mailService.send({
      to: payload.email,
      subject: `You're invited to ${tenant.name} on Snipet`,
      text: `${ctx.user.name ?? "Someone"} invited you to join ${tenant.name} on Snipet.\n\nOpen this link to accept:\n${link}\n\nIt expires in 7 days.`,
    });
  }

  /** Joins the invite's tenant, if it was sent to the caller's email, and signs in to it. Accepting twice is harmless. */
  async accept(ctx: AppContext, token: string): Promise<AuthResponse> {
    const invite = await this.linkTokens.verify<InvitePayload>("invite", token);
    const user = await this.userService.findById(ctx, ctx.user.id);
    if (user.email?.toLowerCase() !== invite.email) throw new ForbiddenException("the invite is for another email");

    const members = this.repositoryOf(ctx.withTenant(invite.tid), TenantMember);
    if (!(await members.existsBy({ userId: user.id }))) await members.insert({ userId: user.id, role: invite.role });
    return this.authService.signIn(ctx, user.id, invite.tid);
  }
}
