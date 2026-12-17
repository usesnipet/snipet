import { RunEvents } from "#src/core/run/run.events.js";
import { Injectable, InternalServerErrorException, Logger, NotFoundException } from "@nestjs/common";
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

/** The owner columns of the caller's sessions. A chat's session belongs to the chat, not to who wrote. */
const ownerColumnsOf = (ctx: AppContext) => ({
  userId: ctx.owner.userId,
  appId: ctx.owner.appId,
  endUserId: ctx.chatId ? null : ctx.endUserId,
  chatId: ctx.chatId,
});

/** Where clause matching the caller's sessions, a null owner column matching only null. */
export const ownedBy = (ctx: AppContext) => {
  const { userId, appId, endUserId, chatId } = ownerColumnsOf(ctx);
  return {
    userId: userId ?? IsNull(),
    appId: appId ?? IsNull(),
    endUserId: endUserId ?? IsNull(),
    chatId: chatId ?? IsNull(),
  };
};

/** The caller's sessions and their messages: every read and write is scoped to the owner in ctx. */
@Injectable()
export class AgentSessionService extends CrudService<AgentSessionEntity, AppContext> {
  private readonly logger = new Logger(AgentSessionService.name);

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
    const session = await super.create(ctx, { ...dto, ...ownerColumnsOf(ctx) });
    return this.withExternalUserId(ctx, session);
  }

  /** The id of the chat's one session with the agent, created by its first message. */
  async ensureChat(ctx: AppContext, agentId: string, title: string): Promise<string> {
    if (!ctx.chatId) throw new InternalServerErrorException("not called from a chat");
    const where = { agentId, ...ownedBy(ctx) };
    const session = await this.repository(ctx).findOne({ select: { id: true }, where });
    if (session) return session.id;
    // Two first messages at once: one inserts, both read its row.
    await this.repository(ctx)
      .createQueryBuilder()
      .insert()
      .values({ ...ownerColumnsOf(ctx), tenantId: ctx.tenantId, agentId, title })
      .orIgnore()
      .execute();
    const { id } = await this.repository(ctx).findOneOrFail({ select: { id: true }, where });
    this.logger.log(`session ${id}: created for chat ${ctx.chatId} of app ${ctx.owner.appId}, agent ${agentId}`);
    return id;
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
    this.logger.log(`session ${id}: deleted, ${runningRuns.length} running runs aborted`);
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

  /** The caller only reaches their own sessions, so the end user's external id is the caller's; a chat's has none. */
  private withExternalUserId(ctx: AppContext, session: AgentSessionEntity): AgentSessionEntity {
    return Object.assign(session, { externalUserId: session.endUserId && ctx.owner.externalUserId });
  }
}
