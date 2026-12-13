import { AppContext } from "#src/common/context/app-context.js";
import { DEFAULT_TENANT_ID } from "#src/common/tenant/tenant-owned-entity.js";
import { env } from "#src/env.js";
import { ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from "@nestjs/common";
import { CrudService, FilterQuery } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { UserEntity } from "../user/user.entity.js";
import { UserService } from "../user/user.service.js";

import { TenantMemberEntity } from "./tenant-member.entity.js";
import { TenantPolicy } from "./tenant.policy.js";

import type { CreateTenantMember, Paginated, UpdateTenantMember } from "@snipet/shared";

/**
 * The members of the request's tenant: the scoped repository makes a member of
 * another tenant a 404. Single-tenant, the admin creates, edits and deletes the
 * users themselves; multi-tenant, people join by invite and own their account,
 * so the admin only changes roles and removes memberships.
 *
 * Each tenant has one root, its owner. Nobody else changes or removes the root, and the root can't leave: it
 * transfers the tenant to an admin first, and leaves as an admin.
 */
@Injectable()
export class TenantMemberService extends CrudService<TenantMemberEntity, AppContext> implements OnApplicationBootstrap {
  private readonly logger = new Logger(TenantMemberService.name);

  constructor(
    manager: EntityManager,
    private readonly userService: UserService,
    private readonly tenantPolicy: TenantPolicy,
  ) {
    super(manager, TenantMemberEntity);
  }

  override filter(ctx: AppContext, query: FilterQuery<TenantMemberEntity>): Promise<Paginated<TenantMemberEntity>> {
    return super.filter(ctx, {
      ...query,
      relations: { user: true },
    });
  }

  override async findById(ctx: AppContext, id: string): Promise<TenantMemberEntity> {
    const member = await this.repository(ctx).findOne({
      where: { id },
      relations: { user: true },
    });
    if (!member) throw new NotFoundException("Member not found");
    return member;
  }

  /** Creates the user, then their membership of the request's tenant, in one transaction. */
  override create(ctx: AppContext, dto: CreateTenantMember): Promise<TenantMemberEntity> {
    if (this.tenantPolicy.multiTenant) throw new ForbiddenException("members join by invite");
    return this.add(ctx, dto);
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
    if (member.role === Role.Root && member.userId !== ctx.user.id) {
      throw new ForbiddenException("only the root can change the root");
    }

    await this.transaction(ctx, async (ctx) => {
      if (role) await super.updateById(ctx, id, { role });
      if (hasUserFields) await this.userService.updateById(ctx, member.userId, userFields);
    });
  }

  /** Removes the membership; single-tenant, the user's account with it. The root can't be removed. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await this.transaction(ctx, async (ctx) => {
      const member = await this.findById(ctx, id);
      if (member.role === Role.Root) throw new ForbiddenException("the root can't be removed");
      if (this.tenantPolicy.multiTenant) await super.deleteById(ctx, id);
      else await this.userService.deleteById(ctx, member.userId);
    });
  }

  /** The caller leaves the request's tenant; their account stays. The root transfers the tenant first. */
  async leave(ctx: AppContext): Promise<void> {
    const member = await this.repository(ctx).findOneBy({ userId: ctx.user.id });
    if (!member) throw new NotFoundException("Member not found");
    if (member.role === Role.Root) throw new ForbiddenException("transfer the workspace to an admin before leaving");
    await super.deleteById(ctx, member.id);
  }

  /** The caller, the request's tenant's root, makes the admin `id` the root and becomes an admin. */
  async transferRoot(ctx: AppContext, id: string): Promise<void> {
    await this.transaction(ctx, async (ctx) => {
      const membersRepo = this.repository(ctx);
      const root = await membersRepo.findOneBy({ userId: ctx.user.id, role: Role.Root });
      if (!root) throw new ForbiddenException("only the root can transfer the workspace");
      const member = await this.findById(ctx, id);
      if (member.role !== Role.Admin) throw new ForbiddenException("the workspace can only go to an admin");
      // Demote first: the database allows one root per tenant.
      await super.updateById(ctx, root.id, { role: Role.Admin });
      await super.updateById(ctx, member.id, { role: Role.Root });
    });
  }

  /** Creates the user and their membership with any role, the root included. */
  private add(ctx: AppContext, dto: Omit<CreateTenantMember, "role"> & { role: Role }): Promise<TenantMemberEntity> {
    const { role, ...userFields } = dto;
    return this.transaction(ctx, async (ctx) => {
      const user = await this.userService.create(ctx, userFields);
      const member = await super.create(ctx, { tenantId: ctx.tenantId, userId: user.id, role });
      return { ...member, user };
    });
  }

  /** The user's memberships in every tenant, with the tenant, oldest first: what a session can be opened in. */
  findByUser(ctx: AppContext, userId: string): Promise<TenantMemberEntity[]> {
    return this.repository(ctx.unscoped()).find({
      where: { userId },
      relations: { tenant: true },
      order: { createdAt: "ASC" },
    });
  }

  /** On an empty install, creates the root user from the env as admin of the single tenant. */
  async onApplicationBootstrap(): Promise<void> {
    // Multi-tenant, the first users sign up; single-tenant, nobody could.
    if (this.tenantPolicy.multiTenant) return;

    if (!env.ROOT_USERNAME || !env.ROOT_PASSWORD) {
      throw new Error("ROOT_USERNAME and ROOT_PASSWORD are required to create the first user");
    }

    const ctx = AppContext.create("bootstrap:root-user").withTenant(DEFAULT_TENANT_ID);
    if ((await this.repositoryOf(ctx, UserEntity).count()) > 0) return;

    await this.add(ctx, {
      username: env.ROOT_USERNAME,
      name: env.ROOT_USERNAME,
      password: env.ROOT_PASSWORD,
      role: Role.Root,
    });
    this.logger.log(`created root user "${env.ROOT_USERNAME}"`);
  }
}
