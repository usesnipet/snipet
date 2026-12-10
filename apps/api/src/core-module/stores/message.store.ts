import { AppContext } from "#src/common/context/app-context.js";
import { AgentRunEntity } from "#src/modules/agent-run/agent-run.entity.js";
import { AgentMessageEntity } from "#src/modules/agent-session/agent-message.entity.js";
import { Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager, In } from "typeorm";

import type { MessageStore } from "#src/core/store/message.store.js";
import type { LLMMessage } from "@snipet/shared/core";

/** The core's MessageStore on the agent_messages table. */
@Injectable()
export class DatabaseMessageStore extends BaseService<AppContext> implements MessageStore {
  constructor(protected readonly manager: EntityManager) {
    super(manager);
  }

  async listRecent(ctx: AppContext, sessionId: string, runs: number): Promise<AgentMessageEntity[]> {
    const recentRuns = await this.repositoryOf(ctx, AgentRunEntity).find({
      select: { id: true },
      where: { sessionId },
      order: { createdAt: "DESC" },
      take: runs,
    });
    return this.repositoryOf(ctx, AgentMessageEntity).find({
      where: { runId: In(recentRuns.map((run) => run.id)) },
      order: { id: "ASC" },
    });
  }

  add(ctx: AppContext, run: AgentRunEntity, message: LLMMessage, model: string | null): Promise<AgentMessageEntity> {
    const messages = this.repositoryOf(ctx, AgentMessageEntity);
    return messages.save(messages.create({ sessionId: run.sessionId, runId: run.id, ...message, model }));
  }
}
