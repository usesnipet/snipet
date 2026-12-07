import { AppContext } from "#src/common/context/app-context.js";
import { DEFAULT_TENANT_ID } from "#src/common/tenant/tenant-entity.js";
import { env } from "#src/env.js";
import { ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from "@nestjs/common";
import { CrudService, FilterQuery } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { User } from "../user/user.entity.js";
import { UserService } from "../user/user.service.js";

import { TenantMember } from "./tenant-member.entity.js";
import { TenantPolicy } from "./tenant.policy.js";

import type { CreateTenantMember, Paginated, UpdateTenantMember } from "@snipet/shared";

/**
 * The members of the request's tenant: the scoped repository makes a member of
 * another tenant a 404. Single-tenant, the admin creates, edits and deletes the
 * users themselves; multi-tenant, people join by invite and own their account,
 * so the admin only changes roles and removes memberships. Either way a tenant
 * keeps at least one admin.
 */
@Injectable()
export class TenantMemberService extends CrudService<TenantMember, AppContext> implements OnApplicationBootstrap {
  private readonly logger = new Logger(TenantMemberService.name);

  constructor(
    manager: EntityManager,
    private readonly userService: UserService,
    private readonly tenantPolicy: TenantPolicy,
  ) {
    super(manager, TenantMember);
  }

  override filter(ctx: AppContext, query: FilterQuery<TenantMember>): Promise<Paginated<TenantMember>> {
    return super.filter(ctx, {
      ...query,
      relations: { user: true },
    });
  }

  override async findById(ctx: AppContext, id: string): Promise<TenantMember> {
    const member = await this.repository(ctx).findOne({
      where: { id },
      relations: { user: true },
    });
    if (!member) throw new NotFoundException("Member not found");
    return member;
  }

  /** Creates the user, then their membership of the request's tenant, in one transaction. */
  override create(ctx: AppContext, dto: CreateTenantMember): Promise<TenantMember> {
    if (this.tenantPolicy.multiTenant) throw new ForbiddenException("members join by invite");
    const { role, ...userFields } = dto;
    return this.transaction(ctx, async (ctx) => {
      const user = await this.userService.create(ctx, userFields);
      const member = await super.create(ctx, { tenantId: ctx.tenantId, userId: user.id, role });
      return { ...member, user };
    });
  }

  /** The role on the membership; the rest on the user. */
  override async updateById(ctx: AppContext, id: string, dto: UpdateTenantMember): Promise<void> {
    const { role, ...userFields } = dto;
    const hasUserFields = Object.keys(userFields).length > 0;
    if (hasUserFields && this.tenantPolicy.multiTenant) {
      throw new ForbiddenException("members manage their own account");
    }
    const member = await this.findById(ctx, id);
    if (role && member.userId === ctx.user.id) throw new ForbiddenException("You cannot update your own role");

    await this.transaction(ctx, async (ctx) => {
      if (role) {
        if (role !== Role.Admin) await this.checkAnotherAdmin(ctx, member);
        await super.updateById(ctx, id, { role });
      }
      if (hasUserFields) await this.userService.updateById(ctx, member.userId, userFields);
    });
  }

  /** Removes the membership; single-tenant, the user's account with it. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await this.transaction(ctx, async (ctx) => {
      const member = await this.findById(ctx, id);
      await this.checkAnotherAdmin(ctx, member);
      if (this.tenantPolicy.multiTenant) await super.deleteById(ctx, id);
      else await this.userService.deleteById(ctx, member.userId);
    });
  }

  /** The caller leaves the request's tenant; their account stays. */
  async leave(ctx: AppContext): Promise<void> {
    await this.transaction(ctx, async (ctx) => {
      const member = await this.repository(ctx).findOneBy({ userId: ctx.user.id });
      if (!member) throw new NotFoundException("Member not found");
      await this.checkAnotherAdmin(ctx, member);
      await super.deleteById(ctx, member.id);
    });
  }

  /** A tenant can't lose its last admin: refuses to demote or remove `member` if they are it. */
  private async checkAnotherAdmin(ctx: AppContext, member: TenantMember): Promise<void> {
    if (member.role !== Role.Admin) return;
    const admins = await this.repository(ctx).countBy({ role: Role.Admin });
    if (admins <= 1) throw new ForbiddenException("a tenant needs at least one admin");
  }

  /** The user's memberships in every tenant, with the tenant, oldest first: what a session can be opened in. */
  findByUser(ctx: AppContext, userId: string): Promise<TenantMember[]> {
    return this.repository(ctx.unscoped()).find({
      where: { userId },
      relations: { tenant: true },
      order: { createdAt: "ASC" },
    });
  }

  /** On an empty install, creates the root user from the env as admin of the single tenant. */
  async onApplicationBootstrap(): Promise<void> {
    const ctx = AppContext.create("bootstrap:root-user").withTenant(DEFAULT_TENANT_ID);
    if ((await this.repositoryOf(ctx, User).count()) > 0) return;

    if (!env.ROOT_USERNAME || !env.ROOT_PASSWORD) {
      // Multi-tenant, the first users sign up; single-tenant, nobody could.
      if (this.tenantPolicy.multiTenant) return;
      throw new Error("ROOT_USERNAME and ROOT_PASSWORD are required to create the first user");
    }
    await this.create(ctx, {
      username: env.ROOT_USERNAME,
      name: env.ROOT_USERNAME,
      password: env.ROOT_PASSWORD,
      role: Role.Admin,
    });
    this.logger.log(`created root user "${env.ROOT_USERNAME}"`);
  }
}
