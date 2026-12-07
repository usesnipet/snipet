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

import type { CreateTenantMember, Paginated, UpdateTenantMember } from "@snipet/shared";

/**
 * The members of the request's tenant. Every route is scoped to ctx.tenantId,
 * so a member of another tenant is a 404. On self-host the admin creates the
 * user along with the membership.
 */
@Injectable()
export class TenantMemberService extends CrudService<TenantMember, AppContext> implements OnApplicationBootstrap {
  private readonly logger = new Logger(TenantMemberService.name);

  constructor(
    manager: EntityManager,
    private readonly userService: UserService,
  ) {
    super(manager, TenantMember);
  }

  override filter(ctx: AppContext, query: FilterQuery<TenantMember>): Promise<Paginated<TenantMember>> {
    return super.filter(ctx, {
      ...query,
      where: { ...query.where, tenantId: ctx.tenantId },
      relations: { user: true },
    });
  }

  override async findById(ctx: AppContext, id: string): Promise<TenantMember> {
    const member = await this.repository(ctx).findOne({
      where: { id, tenantId: ctx.tenantId },
      relations: { user: true },
    });
    if (!member) throw new NotFoundException("Member not found");
    return member;
  }

  /** Creates the user, then their membership of the request's tenant, in one transaction. */
  override create(ctx: AppContext, dto: CreateTenantMember): Promise<TenantMember> {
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
    const member = await this.findById(ctx, id);
    if (role && member.userId === ctx.user.id) throw new ForbiddenException("You cannot update your own role");

    await this.transaction(ctx, async (ctx) => {
      if (role) await super.updateById(ctx, id, { role });
      if (Object.keys(userFields).length) await this.userService.updateById(ctx, member.userId, userFields);
    });
  }

  /** Deletes the user, and with them the membership. ponytail: right for self-host's single tenant; the cloud must remove only the membership. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    const member = await this.findById(ctx, id);
    await this.userService.deleteById(ctx, member.userId);
  }

  /** The user's memberships with their tenant, oldest first: what a session can be opened in. */
  findByUser(ctx: AppContext, userId: string): Promise<TenantMember[]> {
    return this.repository(ctx).find({ where: { userId }, relations: { tenant: true }, order: { createdAt: "ASC" } });
  }

  /** On an empty install, creates the root user from the env as admin of the single tenant. */
  async onApplicationBootstrap(): Promise<void> {
    const ctx = AppContext.create("bootstrap:root-user").withTenant(DEFAULT_TENANT_ID);
    if ((await this.repositoryOf(ctx, User).count()) > 0) return;

    if (!env.ROOT_USERNAME || !env.ROOT_PASSWORD) {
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
