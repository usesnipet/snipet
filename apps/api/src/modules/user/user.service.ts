import { AppContext } from "#src/common/context/app-context.js";
import { Injectable } from "@nestjs/common";
import { CrudService } from "@snipet/server-common";
import { hash } from "bcryptjs";
import { DeepPartial, EntityManager, QueryDeepPartialEntity } from "typeorm";

import { UserEntity } from "./user.entity.js";

export const hashPassword = (password: string) => hash(password, 10);

/** The user's own account. Which tenants they're in, and their role there, is the tenant members' business. */
@Injectable()
export class UserService extends CrudService<UserEntity, AppContext> {
  constructor(manager: EntityManager) {
    super(manager, UserEntity);
  }

  /** Matches the username or the email (in any case), and includes the password hash, which is never selected otherwise. */
  findByLoginWithPassword(ctx: AppContext, login: string): Promise<UserEntity | null> {
    return this.repository(ctx)
      .createQueryBuilder("user")
      .addSelect("user.password")
      .where("user.username = :login OR lower(user.email) = lower(:login)", { login })
      .getOne();
  }

  findByIdWithPassword(ctx: AppContext, id: string): Promise<UserEntity | null> {
    return this.repository(ctx)
      .createQueryBuilder("user")
      .addSelect("user.password")
      .where("user.id = :id", { id })
      .getOne();
  }

  /** Hashes the password and leaves the hash out of the returned user. */
  override async create(ctx: AppContext, dto: DeepPartial<UserEntity>): Promise<UserEntity> {
    const { password, ...user } = await super.create(ctx, { ...dto, password: await hashPassword(dto.password!) });
    return user as UserEntity;
  }

  override async updateById(ctx: AppContext, id: string, dto: QueryDeepPartialEntity<UserEntity>): Promise<void> {
    if (typeof dto.password === "string") dto = { ...dto, password: await hashPassword(dto.password) };
    await super.updateById(ctx, id, dto);
  }

  setPassword(ctx: AppContext, id: string, password: string): Promise<void> {
    return this.updateById(ctx, id, { password });
  }
}
