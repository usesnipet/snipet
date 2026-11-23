import { AppContext } from "#src/common/context/app-context.js";
import { MemoryProfileStore } from "#src/core/store/memory-profile.store.js";
import { ALL_SCOPES, MemoryScope } from "#src/core/store/memory.store.js";
import { MemoryProfile as MemoryProfileEntity } from "#src/modules/memory/memory-profile.entity.js";
import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager, IsNull } from "typeorm";

import type { MemoryProfile } from "#src/core/store/memory-profile.store.js";
import type { MemoryTarget } from "#src/core/store/memory.store.js";

/** The owner columns of one scope's row. */
type Owner = Pick<MemoryProfileEntity, "agentId" | "userId" | "appId" | "externalUserId">;

/** The core's MemoryProfileStore on the memory_profiles table. */
@Injectable()
export class DatabaseMemoryProfileStore extends BaseService<AppContext> implements MemoryProfileStore {
  constructor(protected readonly manager: EntityManager) {
    super(manager);
  }

  async get(ctx: AppContext, target: MemoryTarget, scopes = ALL_SCOPES): Promise<MemoryProfile[]> {
    const owners = scopes.flatMap((scope) => {
      const owner = this.ownerOf(ctx, target, scope);
      return owner ? [this.whereOf(ctx, owner)] : [];
    });
    if (!owners.length) return [];
    const rows = await this.repositoryOf(ctx, MemoryProfileEntity).findBy(owners);
    return rows.map((row) => ({
      scope: row.userId || row.appId ? MemoryScope.USER : MemoryScope.AGENT,
      content: row.content,
      updatedAt: row.updatedAt,
    }));
  }

  update(
    ctx: AppContext,
    target: MemoryTarget,
    scope: MemoryScope,
    change: (content: string) => string,
  ): Promise<string> {
    const owner = this.ownerOf(ctx, target, scope);
    if (!owner) throw new Error(`a session without ${scope} has no ${scope} memory`);
    return this.transaction(ctx, async (ctx) => {
      const profiles = this.repositoryOf(ctx, MemoryProfileEntity);
      // Make sure the row exists, then lock it: two first writes can't both insert,
      // and later writers wait here instead of overwriting each other.
      await profiles
        .createQueryBuilder()
        .insert()
        .values({ ...owner, content: "" })
        .orIgnore()
        .execute();
      const row = await profiles.findOneOrFail({
        where: this.whereOf(ctx, owner),
        lock: { mode: "pessimistic_write" },
      });
      const content = change(row.content);
      if (content) await profiles.update(row.id, { content });
      else await profiles.delete(row.id);
      return content;
    });
  }

  /** The owner columns of `scope`, or null when the target has no such scope (an API key call without an end user). */
  private ownerOf(_ctx: AppContext, target: MemoryTarget, scope: MemoryScope): Owner | null {
    const none = { agentId: target.agentId, userId: null, appId: null, externalUserId: null };
    if (scope === MemoryScope.AGENT) return none;
    if (!target.appId) return { ...none, userId: target.userId };
    if (!target.externalUserId) return null;
    return { ...none, appId: target.appId, externalUserId: target.externalUserId };
  }

  /** The owner as a where clause: a null column has to match IS NULL, not `= NULL`. */
  private whereOf(_ctx: AppContext, owner: Owner) {
    return {
      agentId: owner.agentId,
      userId: owner.userId ?? IsNull(),
      appId: owner.appId ?? IsNull(),
      externalUserId: owner.externalUserId ?? IsNull(),
    };
  }
}
