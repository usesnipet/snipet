import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { MailService } from "#src/infra/mail/mail.service.js";
import { storageKeyOf } from "#src/infra/storage/utils.js";
import { AgentEntity } from "#src/modules/agent/agent.entity.js";
import { AuthService } from "#src/modules/auth/auth.service.js";
import { FilesStorage } from "#src/modules/files/files.storage.js";
import { KnowledgeBaseEntity } from "#src/modules/knowledge/base/knowledge-base.entity.js";
import { KnowledgeBaseService } from "#src/modules/knowledge/base/knowledge-base.service.js";
import { LlmConnectionService } from "#src/modules/llm-connection/llm-connection.service.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { TenantMemberEntity } from "#src/modules/tenant/tenant-member.entity.js";
import { TenantMemberService } from "#src/modules/tenant/tenant-member.service.js";
import { TenantEntity } from "#src/modules/tenant/tenant.entity.js";
import { UserService } from "#src/modules/user/user.service.js";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { hasRole, Role } from "@snipet/shared";
import { EntityManager, MoreThan, Not } from "typeorm";

import { LinkTokens } from "../link-token/link-tokens.js";

import { TenantInviteEntity } from "./tenant-invite.entity.js";

import type { AuthResponse } from "@snipet/shared";
import type { InviteMember, InvitePayload, UpdateTenant } from "@snipet/shared/ee";

const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** A user's tenants: creating, renaming and deleting one, switching between them, leaving, and the invites that let others in. */
@Injectable()
export class CloudTenantService extends BaseService<AppContext> {
  private readonly logger = new Logger(CloudTenantService.name);

  constructor(
    manager: EntityManager,
    private readonly authService: AuthService,
    private readonly tenantMemberService: TenantMemberService,
    private readonly userService: UserService,
    private readonly linkTokens: LinkTokens,
    private readonly mailService: MailService,
    private readonly filesStorage: FilesStorage,
    private readonly knowledgeBaseService: KnowledgeBaseService,
    private readonly quotaService: QuotaService,
    private readonly llmConnectionService: LlmConnectionService,
  ) {
    super(manager);
  }

  /** The caller's memberships, with their tenants. */
  mine(ctx: AppContext): Promise<TenantMemberEntity[]> {
    return this.tenantMemberService.findByUser(ctx, ctx.user.id);
  }

  /**
   * Creates a tenant with the caller as its root and signs them in to it. It
   * starts with the platform's managed LLM connections and an agent on them.
   */
  async create(ctx: AppContext, name: string): Promise<AuthResponse> {
    const { tenant, connections } = await this.transaction(ctx, async (ctx) => {
      const tenant = await this.repositoryOf(ctx, TenantEntity).save({ name });
      const tenantCtx = ctx.withTenant(tenant.id);
      await this.repositoryOf(tenantCtx, TenantMemberEntity).insert({ userId: ctx.user.id, role: Role.Root });
      const connections = await this.llmConnectionService.provisionManaged(tenantCtx);
      if (connections.length) {
        const agentRepo = this.repositoryOf(tenantCtx, AgentEntity);
        await agentRepo.save(
          agentRepo.create({
            name: "Assistant",
            description: "A general assistant, ready to use.",
            systemPrompt: "You are a helpful assistant. Answer clearly and concisely.",
            // provisionManaged keeps MANAGED_LLMS's order: each connection runs its entry's first model, the next as failover.
            llms: connections.map((conn, order) => ({
              connectionId: conn.id,
              model: env.MANAGED_LLMS[order].models[0],
              order,
            })),
          }),
        );
      }
      return { tenant, connections };
    });
    // After the commit: the sync runs outside the transaction and fills the models the agent needs.
    for (const { id } of connections) void this.llmConnectionService.sync(ctx.withTenant(tenant.id), id);
    return this.authService.signIn(ctx, ctx.user.id, tenant.id);
  }

  switch(ctx: AppContext, tenantId: string): Promise<AuthResponse> {
    return this.authService.signIn(ctx, ctx.user.id, tenantId);
  }

  /**
   * Renames `tenantId` and sets its picture: a data URL is uploaded, null removes it, and
   * anything else (the current URL) keeps it. Its admins and root only.
   */
  async update(ctx: AppContext, tenantId: string, { name, avatar: avatarInput }: UpdateTenant): Promise<TenantEntity> {
    await this.checkRole(ctx, tenantId, Role.Admin);
    const tenantsRepo = this.repositoryOf(ctx, TenantEntity);
    const previous = await tenantsRepo.findOneByOrFail({ id: tenantId });
    const avatar = avatarInput?.startsWith("data:")
      ? await this.filesStorage.putDataUrl("tenants", avatarInput)
      : avatarInput === null
        ? null
        : undefined;
    try {
      await tenantsRepo.update(tenantId, avatar === undefined ? { name } : { name, avatar });
    } catch (error) {
      if (avatar) await this.removeFile(avatar);
      throw error;
    }
    if (avatar !== undefined && previous.avatar) await this.removeFile(previous.avatar);
    return tenantsRepo.findOneByOrFail({ id: tenantId });
  }

  /**
   * Deletes `tenantId` and everything in it; its root only. The database cascades
   * from the tenant row; what lives outside it (knowledge vectors and files, pictures) is
   * removed here. Members' sessions there move to their next tenant on refresh.
   */
  async remove(ctx: AppContext, tenantId: string): Promise<void> {
    await this.checkRole(ctx, tenantId, Role.Root);
    const tenantCtx = ctx.withTenant(tenantId);
    const tenant = await this.repositoryOf(ctx, TenantEntity).findOneByOrFail({ id: tenantId });
    // Bases go first, through their service: it clears their vectors and files, and their
    // llm connection key is RESTRICT, which the cascade would trip on.
    const knowledgeBases = await this.repositoryOf(tenantCtx, KnowledgeBaseEntity).find({ select: { id: true } });
    for (const knowledgeBase of knowledgeBases) await this.knowledgeBaseService.deleteById(tenantCtx, knowledgeBase.id);
    const agents = await this.repositoryOf(tenantCtx, AgentEntity).find({ select: { id: true, avatar: true } });

    await this.repositoryOf(ctx, TenantEntity).delete(tenantId);

    const pictures = [tenant.avatar, ...agents.map((agent) => agent.avatar)].filter((path) => path !== null);
    await Promise.all(pictures.map((path) => this.removeFile(path)));
  }

  /** The caller leaves `tenantId`; a refresh then signs them in to their next tenant, or none. */
  leave(ctx: AppContext, tenantId: string): Promise<void> {
    return this.tenantMemberService.leave(ctx.withTenant(tenantId));
  }

  /** The request's tenant's pending invites, newest first. */
  listInvites(ctx: AppContext): Promise<TenantInviteEntity[]> {
    return this.repositoryOf(ctx, TenantInviteEntity).find({ order: { createdAt: "DESC" } });
  }

  /**
   * Emails an invite to the request's tenant, replacing any pending one for the
   * same email. Whoever opens it signs up or signs in with that email to join.
   */
  async invite(ctx: AppContext, { email, role }: InviteMember): Promise<void> {
    const tenant = await this.repositoryOf(ctx, TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    // Other pending invites hold a seat; this email's own is replaced.
    const pendingInvites = await this.repositoryOf(ctx, TenantInviteEntity).countBy({
      email: Not(email.toLowerCase()),
      expiresAt: MoreThan(new Date()),
    });
    await this.quotaService.check(ctx, "members", pendingInvites);
    const invite = await this.transaction(ctx, async (ctx) => {
      const invites = this.repositoryOf(ctx, TenantInviteEntity);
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
    const { affected } = await this.repositoryOf(ctx, TenantInviteEntity).delete(id);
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

  /** Invites sent to the caller's email by any tenant, still valid, with their tenants; newest first. */
  async listReceivedInvites(ctx: AppContext): Promise<TenantInviteEntity[]> {
    const user = await this.userService.findById(ctx, ctx.user.id);
    if (!user.email) return [];
    return this.repositoryOf(ctx.unscoped(), TenantInviteEntity).find({
      where: { email: user.email.toLowerCase(), expiresAt: MoreThan(new Date()) },
      relations: { tenant: true },
      order: { createdAt: "DESC" },
    });
  }

  /** Joins the tenant of an invite sent to the caller's email, as `accept` does from the emailed link. */
  async acceptReceivedInvite(ctx: AppContext, id: string): Promise<AuthResponse> {
    const invite = await this.findReceivedInvite(ctx, id);
    await this.transaction(ctx.withTenant(invite.tenantId), (ctx) => this.useInvite(ctx, invite.id, ctx.user.id));
    return this.authService.signIn(ctx, ctx.user.id, invite.tenantId);
  }

  /** Turns down an invite sent to the caller's email; its link stops working. */
  async declineReceivedInvite(ctx: AppContext, id: string): Promise<void> {
    const invite = await this.findReceivedInvite(ctx, id);
    await this.repositoryOf(ctx.unscoped(), TenantInviteEntity).delete(invite.id);
  }

  /** An invite for someone else's email is not found, so ids can't be probed. */
  private async findReceivedInvite(ctx: AppContext, id: string): Promise<TenantInviteEntity> {
    const user = await this.userService.findById(ctx, ctx.user.id);
    const invite = await this.repositoryOf(ctx.unscoped(), TenantInviteEntity).findOneBy({ id });
    if (!invite || !user.email || invite.email !== user.email.toLowerCase()) {
      throw new NotFoundException("Invite not found");
    }
    return invite;
  }

  /**
   * Refuses unless the caller has at least `minRole` in `tenantId`, read from the database rather than
   * the token, which names one tenant and can be minutes old. A tenant they're not in is not found.
   */
  private async checkRole(ctx: AppContext, tenantId: string, minRole: Role): Promise<void> {
    const memberships = await this.tenantMemberService.findByUser(ctx, ctx.user.id);
    const member = memberships.find((membership) => membership.tenantId === tenantId);
    if (!member) throw new NotFoundException("Tenant not found");
    if (!hasRole(member.role, minRole)) throw new ForbiddenException(`only the workspace's ${minRole} can do this`);
  }

  /** An orphaned file is harmless; a failed cleanup must not fail the request. */
  private async removeFile(pathOrUrl: string): Promise<void> {
    await this.filesStorage.delete(storageKeyOf(pathOrUrl)).catch((error: unknown) => {
      this.logger.warn(`Could not delete ${pathOrUrl}: ${String(error)}`);
    });
  }

  /**
   * Adds `userId` to the request's tenant with the invite's role, and deletes
   * the invite. Also called by signup, for an invite opened before the account existed.
   */
  async useInvite(ctx: AppContext, inviteId: string, userId: string): Promise<void> {
    const invites = this.repositoryOf(ctx, TenantInviteEntity);
    const invite = await invites.findOneBy({ id: inviteId });
    if (!invite || invite.expiresAt < new Date()) throw new BadRequestException("invalid or expired link");
    await invites.delete(invite.id);

    const members = this.repositoryOf(ctx, TenantMemberEntity);
    if (await members.existsBy({ userId })) return;
    await this.quotaService.check(ctx, "members");
    await members.insert({ userId, role: invite.role });
  }
}
