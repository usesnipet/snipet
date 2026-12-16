import { RunEvents } from "#src/core/run/run.events.js";
import { Injectable, NotFoundException } from "@nestjs/common";
import { CrudService } from "@snipet/server-common";
import { AgentRunStatus } from "@snipet/shared";
import { EntityManager, IsNull, LessThan } from "typeorm";

import { AgentRunEntity } from "../agent-run/agent-run.entity.js";

import { AgentMessageEntity } from "./agent-message.entity.js";
import { AgentSessionEntity } from "./agent-session.entity.js";

import type { FindAgentMessagesParams, Paginated } from "@snipet/shared";
import type { AppContext } from "#src/common/context/app-context.js";
import type { FilterQuery } from "@snipet/server-common";
import type { DeepPartial } from "typeorm";

/** Where clause matching the caller's sessions, a null owner column matching only null. */
export const ownedBy = (ctx: AppContext) => ({
  userId: ctx.owner.userId ?? IsNull(),
  appId: ctx.owner.appId ?? IsNull(),
  endUserId: ctx.endUserId ?? IsNull(),
});

/** The caller's sessions and their messages: every read and write is scoped to ctx.owner. */
@Injectable()
export class AgentSessionService extends CrudService<AgentSessionEntity, AppContext> {
  constructor(
    manager: EntityManager,
    private readonly runEvents: RunEvents,
  ) {
    super(manager, AgentSessionEntity);
  }

  override async filter(
    ctx: AppContext,
    query: FilterQuery<AgentSessionEntity>,
  ): Promise<Paginated<AgentSessionEntity>> {
    const page = await super.filter(ctx, { ...query, where: { ...query.where, ...ownedBy(ctx) } });
    return { ...page, data: page.data.map((session) => this.withExternalUserId(ctx, session)) };
  }

  override async findById(ctx: AppContext, id: string): Promise<AgentSessionEntity> {
    const session = await this.repository(ctx).findOneBy({ id, ...ownedBy(ctx) });
    if (!session) throw new NotFoundException("AgentSession not found");
    return this.withExternalUserId(ctx, session);
  }

  /** A session of the caller: the owner always comes from ctx, never from dto. */
  override async create(ctx: AppContext, dto: DeepPartial<AgentSessionEntity>): Promise<AgentSessionEntity> {
    const { userId, appId } = ctx.owner;
    const session = await super.create(ctx, { ...dto, userId, appId, endUserId: ctx.endUserId });
    return this.withExternalUserId(ctx, session);
  }

  /**
   * Deletes the session with its runs and messages, aborting its running runs
   * first. One started in between isn't aborted: the cascade deletes it, and
   * the runner drops what it can no longer write.
   */
  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await this.findById(ctx, id);
    const runningRuns = await this.repositoryOf(ctx, AgentRunEntity).findBy({
      sessionId: id,
      status: AgentRunStatus.RUNNING,
    });
    for (const run of runningRuns) this.runEvents.abort(run.id);
    await super.deleteById(ctx, id);
  }

  async findMessages(
    ctx: AppContext,
    sessionId: string,
    { take, before }: FindAgentMessagesParams,
  ): Promise<Paginated<AgentMessageEntity>> {
    await this.findById(ctx, sessionId);
    const [data, total] = await this.repositoryOf(ctx, AgentMessageEntity).findAndCount({
      where: { sessionId, ...(before ? { id: LessThan(before) } : {}) },
      order: { id: "DESC" },
      take,
    });
    return { data, total, take, skip: 0 };
  }

  /** The caller only reaches their own sessions, so the end user's external id is the caller's. */
  private withExternalUserId(ctx: AppContext, session: AgentSessionEntity): AgentSessionEntity {
    return Object.assign(session, { externalUserId: ctx.owner.externalUserId });
  }
}
