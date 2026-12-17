import { AppContext } from "#src/common/context/app-context.js";
import { Injectable, Logger } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { EndUserEntity } from "./end-user.entity.js";

/** Who the caller says the end user is. */
type EndUserIdentity = Pick<EndUserEntity, "appId" | "externalId"> & { name?: string | null };

@Injectable()
export class EndUserService extends BaseService<AppContext> {
  private readonly logger = new Logger(EndUserService.name);

  constructor(manager: EntityManager) {
    super(manager);
  }

  private repo(ctx: AppContext) {
    return this.repositoryOf(ctx, EndUserEntity);
  }

  /**
   * The id of the app's end user, created the first time they're seen. Runs on
   * every request made for one, so it only writes when something changed. A
   * missing name keeps the stored one.
   */
  async ensure(ctx: AppContext, { appId, externalId, name }: EndUserIdentity): Promise<string> {
    const endUser = await this.repo(ctx).findOneBy({ appId, externalId });
    if (endUser) {
      if (name && name !== endUser.name) await this.repo(ctx).update(endUser.id, { name });
      return endUser.id;
    }
    await this.repo(ctx)
      .createQueryBuilder()
      .insert()
      .values({ tenantId: ctx.tenantId, appId, externalId, name: name || null })
      .orIgnore()
      .execute();
    const { id } = await this.repo(ctx).findOneByOrFail({ appId, externalId });
    // Without the external id: a host app may use emails.
    this.logger.debug(`end user ${id}: first seen by app ${appId}`);
    return id;
  }
}
