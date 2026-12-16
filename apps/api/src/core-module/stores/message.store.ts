import { AppContext } from "#src/common/context/app-context.js";
import { AgentRunEntity } from "#src/modules/agent-run/agent-run.entity.js";
import { AgentMessageEntity } from "#src/modules/agent-session/agent-message.entity.js";
import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { AgentRunStatus } from "@snipet/shared";
import { EntityManager, In, Not } from "typeorm";

import type { HistoryMessage, MessageStore } from "#src/core/store/message.store.js";
import type { LLMMessage } from "@snipet/shared/core";

/** Who wrote the message, read from its relations. An end user without a name goes by their external id. */
function authorOf({ user, endUser }: AgentMessageEntity): HistoryMessage["author"] {
  if (user) return { id: user.id, name: user.name };
  return endUser ? { id: endUser.id, name: endUser.name ?? endUser.externalId } : null;
}

/** The core's MessageStore on the agent_messages table. */
@Injectable()
export class DatabaseMessageStore extends BaseService<AppContext> implements MessageStore {
  constructor(protected readonly manager: EntityManager) {
    super(manager);
  }

  async listRecent(ctx: AppContext, run: AgentRunEntity, previousRuns: number): Promise<HistoryMessage[]> {
    const finishedRuns = await this.repositoryOf(ctx, AgentRunEntity).find({
      select: { id: true },
      where: { sessionId: run.sessionId, id: Not(run.id), status: Not(AgentRunStatus.RUNNING) },
      order: { createdAt: "DESC" },
      take: previousRuns,
    });
    const runIds = [...finishedRuns.map(({ id }) => id).reverse(), run.id];
    const messages = await this.repositoryOf(ctx, AgentMessageEntity).find({
      where: { runId: In(runIds) },
      relations: { user: true, endUser: true },
      order: { id: "ASC" },
    });
    // The sort is stable: within a run, messages keep their order.
    return messages
      .sort((a, b) => runIds.indexOf(a.runId) - runIds.indexOf(b.runId))
      .map((message) => ({ ...message, author: authorOf(message) }));
  }

  add(ctx: AppContext, run: AgentRunEntity, message: LLMMessage, model: string | null): Promise<AgentMessageEntity> {
    const messages = this.repositoryOf(ctx, AgentMessageEntity);
    return messages.save(messages.create({ sessionId: run.sessionId, runId: run.id, ...message, model }));
  }
}
