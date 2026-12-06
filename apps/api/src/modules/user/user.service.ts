import { AppContext } from "#src/common/context/app-context.js";
import { DEFAULT_TENANT_ID } from "#src/common/tenant/tenant-entity.js";
import { env } from "#src/env.js";
import { ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from "@nestjs/common";
import { CrudService, FilterQuery } from "@snipet/server-common";
import { Role } from "@snipet/shared";
import { hash } from "bcryptjs";
import { DeepPartial, EntityManager, QueryDeepPartialEntity } from "typeorm";

import { TenantMember } from "../tenant/tenant-member.entity.js";

import { User } from "./user.entity.js";

import type { Paginated } from "@snipet/shared";

export const hashPassword = (password: string) => hash(password, 10);

/** A user with their role in the request's workspace: what the users routes return. */
export type WorkspaceUser = Omit<User, "memberships"> & { role: Role };

/** The user and their one loaded membership, which the query filtered to the request's workspace. */
function toWorkspaceUser({ memberships, ...user }: User): WorkspaceUser {
  return { ...user, role: memberships![0].role };
}

/**
 * The users of the request's workspace. Users are global, so every route goes
 * through the membership: a user of another workspace is a 404 here.
 */
@Injectable()
export class UserService extends CrudService<User, AppContext> implements OnApplicationBootstrap {
  private readonly logger = new Logger(UserService.name);

  constructor(manager: EntityManager) {
    super(manager, User);
  }

  /** Matches the username or the email, and includes the password hash, which is never selected otherwise. */
  findByLoginWithPassword(ctx: AppContext, login: string): Promise<User | null> {
    return this.repository(ctx)
      .createQueryBuilder("user")
      .addSelect("user.password")
      .where("user.username = :login OR user.email = :login", { login })
      .getOne();
  }

  findByIdWithPassword(ctx: AppContext, id: string): Promise<User | null> {
    return this.repository(ctx)
      .createQueryBuilder("user")
      .addSelect("user.password")
      .where("user.id = :id", { id })
      .getOne();
  }

  override async filter(ctx: AppContext, query: FilterQuery<User>): Promise<Paginated<WorkspaceUser>> {
    const page = await super.filter(ctx, {
      ...query,
      where: { ...query.where, memberships: { tenantId: ctx.tenantId } },
      relations: { memberships: true },
    });
    return { ...page, data: page.data.map(toWorkspaceUser) };
  }

  override async findById(ctx: AppContext, id: string): Promise<WorkspaceUser> {
    const user = await this.repository(ctx).findOne({
      where: { id, memberships: { tenantId: ctx.tenantId } },
      relations: { memberships: true },
    });
    if (!user) throw new NotFoundException("User not found");
    return toWorkspaceUser(user);
  }

  /** Creates the user as a member of the request's workspace. Hashes the password and leaves the hash out of the result. */
  override create(ctx: AppContext, dto: DeepPartial<User> & { role?: Role }): Promise<WorkspaceUser> {
    const { role = Role.User, ...fields } = dto;
    return this.transaction(ctx, async (ctx) => {
      const { password, ...user } = await super.create(ctx, {
        ...fields,
        password: await hashPassword(fields.password!),
      });
      await this.repositoryOf(ctx, TenantMember).insert({ tenantId: ctx.tenantId, userId: user.id, role });
      return { ...(user as User), role };
    });
  }

  override async updateById(
    ctx: AppContext,
    id: string,
    dto: QueryDeepPartialEntity<User> & { role?: Role },
  ): Promise<void> {
    const { role, ...fields } = dto;
    if (ctx.user.id === id && role) throw new ForbiddenException("You cannot update your own role");
    await this.findById(ctx, id);
    if (typeof fields.password === "string") fields.password = await hashPassword(fields.password);

    await this.transaction(ctx, async (ctx) => {
      await super.updateById(ctx, id, fields);
      if (role) await this.repositoryOf(ctx, TenantMember).update({ tenantId: ctx.tenantId, userId: id }, { role });
    });
  }

  /** Deletes the account. ponytail: self-host has one workspace; the cloud will remove the membership instead. */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await this.findById(ctx, id);
    await super.deleteById(ctx, id);
  }

  /** Skips the workspace check: the caller already proved who the user is. */
  async setPassword(ctx: AppContext, id: string, password: string): Promise<void> {
    await super.updateById(ctx, id, { password: await hashPassword(password) });
  }

  /** The workspaces the user is in, oldest first. */
  memberships(ctx: AppContext, userId: string): Promise<TenantMember[]> {
    return this.repositoryOf(ctx, TenantMember).find({ where: { userId }, order: { createdAt: "ASC" } });
  }

  /** On an empty install, creates the root user from the env as admin of the single workspace. */
  async onApplicationBootstrap(): Promise<void> {
    const ctx = AppContext.create("bootstrap:root-user").withTenant(DEFAULT_TENANT_ID);
    if ((await this.repository(ctx).count()) > 0) return;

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
