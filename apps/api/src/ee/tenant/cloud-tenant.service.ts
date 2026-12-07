import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { AuthService } from "#src/modules/auth/auth.service.js";
import { TenantMember } from "#src/modules/tenant/tenant-member.entity.js";
import { TenantMemberService } from "#src/modules/tenant/tenant-member.service.js";
import { Tenant } from "#src/modules/tenant/tenant.entity.js";
import { UserService } from "#src/modules/user/user.service.js";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { MailService } from "#src/infra/mail/mail.service.js";

import { LinkTokens } from "../link-token/link-tokens.js";

import { TenantInvite } from "./tenant-invite.entity.js";

import type { AuthResponse } from "@snipet/shared";
import type { InviteMember, InvitePayload } from "@snipet/shared/ee";

const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Keeps one person from creating workspaces without end. ponytail: fixed for every account; per plan once billing exists. */
const MAX_ADMIN_TENANTS_PER_USER = 5;

/** A user's tenants: creating one, switching between them, leaving, and the invites that let others in. */
@Injectable()
export class CloudTenantService extends BaseService<AppContext> {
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

  /** Creates a tenant with the caller as its admin and signs them in to it. */
  async create(ctx: AppContext, name: string): Promise<AuthResponse> {
    const adminOf = (await this.tenantMemberService.findByUser(ctx, ctx.user.id)).filter(
      (member) => member.role === Role.Admin,
    );
    if (adminOf.length >= MAX_ADMIN_TENANTS_PER_USER) {
      throw new ForbiddenException(`you can be the admin of at most ${MAX_ADMIN_TENANTS_PER_USER} workspaces`);
    }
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

  /** The request's tenant's pending invites, newest first. */
  listInvites(ctx: AppContext): Promise<TenantInvite[]> {
    return this.repositoryOf(ctx, TenantInvite).find({ order: { createdAt: "DESC" } });
  }

  /**
   * Emails an invite to the request's tenant, replacing any pending one for the
   * same email. Whoever opens it signs up or signs in with that email to join.
   */
  async invite(ctx: AppContext, { email, role }: InviteMember): Promise<void> {
    const tenant = await this.repositoryOf(ctx, Tenant).findOneByOrFail({ id: ctx.tenantId });
    const invite = await this.transaction(ctx, async (ctx) => {
      const invites = this.repositoryOf(ctx, TenantInvite);
      await invites.delete({ email: email.toLowerCase() });
      return invites.save({
        email: email.toLowerCase(),
        role,
        expiresAt: new Date(Date.now() + INVITE_TTL_SECONDS * 1000),
      });
    });

    const payload: InvitePayload = {
      iid: invite.id,
      tid: tenant.id,
      tenantName: tenant.name,
      email: invite.email,
      role,
    };
    const token = await this.linkTokens.sign("invite", payload, INVITE_TTL_SECONDS);
    const link = `${env.WEB_URL}/invite?token=${encodeURIComponent(token)}`;
    await this.mailService.send({
      to: invite.email,
      subject: `You're invited to ${tenant.name} on Snipet`,
      text: `${ctx.user.name ?? "Someone"} invited you to join ${tenant.name} on Snipet.\n\nOpen this link to accept:\n${link}\n\nIt expires in 7 days.`,
    });
  }

  /** Voids the invite's link. */
  async revokeInvite(ctx: AppContext, id: string): Promise<void> {
    const { affected } = await this.repositoryOf(ctx, TenantInvite).delete(id);
    if (!affected) throw new NotFoundException("Invite not found");
  }

  /**
   * Joins the invite's tenant, if it was sent to the caller's email and is
   * still pending, and signs in to it. The invite is used up.
   */
  async accept(ctx: AppContext, token: string): Promise<AuthResponse> {
    const payload = await this.linkTokens.verify<InvitePayload>("invite", token);
    const user = await this.userService.findById(ctx, ctx.user.id);
    if (user.email?.toLowerCase() !== payload.email) throw new ForbiddenException("the invite is for another email");

    await this.transaction(ctx.withTenant(payload.tid), (ctx) => this.useInvite(ctx, payload.iid, user.id));
    return this.authService.signIn(ctx, user.id, payload.tid);
  }

  /**
   * Adds `userId` to the request's tenant with the invite's role, and deletes
   * the invite. Also called by signup, for an invite opened before the account existed.
   */
  async useInvite(ctx: AppContext, inviteId: string, userId: string): Promise<void> {
    const invites = this.repositoryOf(ctx, TenantInvite);
    const invite = await invites.findOneBy({ id: inviteId });
    if (!invite || invite.expiresAt < new Date()) throw new BadRequestException("invalid or expired link");
    await invites.delete(invite.id);

    const members = this.repositoryOf(ctx, TenantMember);
    if (!(await members.existsBy({ userId }))) await members.insert({ userId, role: invite.role });
  }
}
