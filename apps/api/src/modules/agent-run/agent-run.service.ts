import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { AgentRunStatus } from "@snipet/shared";
import { RunEvent, RunEventType } from "@snipet/shared";
import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";
import { EntityManager, MoreThan } from "typeorm";

import { AgentRunner } from "../../core/run/agent.runner.js";
import { RunEvents } from "../../core/run/run.events.js";
import { AgentMessageEntity } from "../agent-session/agent-message.entity.js";
import { AgentSessionService, ownedBy } from "../agent-session/agent-session.service.js";
import { sessionTitleOf } from "../agent-session/session-title.js";
import { AgentService } from "../agent/agent.service.js";
import { AppEntity } from "../app/app.entity.js";

import { AgentRunEntity } from "./agent-run.entity.js";

import type { FindAgentRunsParams, Paginated, StartAgentRun } from "@snipet/shared";
@Injectable()
export class AgentRunService extends BaseService<AppContext> implements OnApplicationBootstrap {
  private readonly logger = new Logger(AgentRunService.name);

  constructor(
    manager: EntityManager,
    private readonly agents: AgentService,
    private readonly sessionService: AgentSessionService,
    private readonly runner: AgentRunner,
    private readonly runEvents: RunEvents,
    private readonly quotaService: QuotaService,
  ) {
    super(manager);
  }

  async onApplicationBootstrap() {
    // Every tenant's runs: a restart interrupted all of them.
    const ctx = AppContext.create("bootstrap:agent-runs").unscoped();
    const { affected } = await this.repositoryOf(ctx, AgentRunEntity).update(
      { status: AgentRunStatus.RUNNING },
      { status: AgentRunStatus.FAILED, error: "interrupted by a server restart", finishedAt: new Date() },
    );
    if (affected) this.logger.warn(`${affected} runs left running by a restart marked failed`);
  }

  async findRuns(ctx: AppContext, { sessionId, take, skip }: FindAgentRunsParams): Promise<Paginated<AgentRunEntity>> {
    await this.sessionService.findById(ctx, sessionId);
    const [data, total] = await this.repositoryOf(ctx, AgentRunEntity).findAndCount({
      where: { sessionId },
      order: { createdAt: "DESC" },
      take,
      skip,
    });
    return { data, total, take, skip };
  }

  async findRun(ctx: AppContext, id: string): Promise<AgentRunEntity> {
    const run = await this.repositoryOf(ctx, AgentRunEntity).findOne({
      where: {
        id,
        session: ownedBy(ctx),
      },
    });
    if (!run) throw new NotFoundException("AgentRun not found");
    return run;
  }

  /**
   * Stores the input and answers it in the background; follow the run's
   * events for the answer.
   */
  async start(ctx: AppContext, dto: StartAgentRun): Promise<AgentRunEntity> {
    const { sessionId, input } = dto;
    const agentId = await this.agentIdOf(ctx, dto.agentId);
    const agent = await this.agents.findById(ctx, agentId);
    if (!agent.enabled) throw new BadRequestException("agent is disabled");
    await this.quotaService.check(ctx, "runsPerMonth");

    if (sessionId) {
      const session = await this.sessionService.findById(ctx, sessionId);
      if (session.agentId !== agentId) throw new BadRequestException("the session belongs to another agent");
    }

    const run = await this.transaction(ctx, async (ctx) => {
      const runsRepo = this.repositoryOf(ctx, AgentRunEntity);
      let id = sessionId;
      if (id) {
        // Also locks the session's row: a start at the same time waits here, then sees this one's run.
        await this.sessionService.updateById(ctx, id, { updatedAt: new Date() });
        // A chat has many people asking at once; anywhere else one person waits for their answer.
        if (!ctx.chatId && (await runsRepo.existsBy({ sessionId: id, status: AgentRunStatus.RUNNING }))) {
          throw new ConflictException("the session already has a running run");
        }
      } else ({ id } = await this.sessionService.create(ctx, { agentId, title: sessionTitleOf(input) }));
      const run = await runsRepo.save({ sessionId: id, status: AgentRunStatus.RUNNING });
      await this.repositoryOf(ctx, AgentMessageEntity).save({
        sessionId: id,
        runId: run.id,
        userId: ctx.owner.userId,
        endUserId: ctx.endUserId,
        role: LLMRole.USER,
        parts: [{ type: LLMMessagePartType.TEXT as const, text: input }],
        model: null,
      });
      return runsRepo.findOneByOrFail({ id: run.id });
    });

    this.logger.debug(
      `run ${run.id}: started in session ${run.sessionId} with agent ${agentId} (tenant ${agent.tenantId})`,
    );
    // Outlives the request: the runner gets the request's context, outside the transaction.
    void this.runner.run(ctx, agent, run).catch((error: unknown) => {
      this.logger.error(
        `run ${run.id}: the runner crashed: ${String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
    });
    return run;
  }

  /**
   * The agent a run talks to: an app's end users always talk to the app's
   * one agent, anyone else names one.
   */
  private async agentIdOf(ctx: AppContext, requested: string | undefined): Promise<string> {
    const { appId } = ctx.owner;
    if (!appId) {
      if (!requested) throw new BadRequestException("agentId is required");
      return requested;
    }
    const app = await this.repositoryOf(ctx, AppEntity).findOne({
      select: { id: true, agentId: true },
      where: { id: appId },
    });
    if (!app?.agentId) throw new BadRequestException("the app has no agent");
    if (requested && requested !== app.agentId) throw new BadRequestException("the app talks to another agent");
    return app.agentId;
  }

  async cancel(ctx: AppContext, id: string): Promise<void> {
    const run = await this.findRun(ctx, id);
    if (run.status !== AgentRunStatus.RUNNING) return;
    // Not live here: nothing is running it, just close it.
    if (!this.runEvents.abort(id)) {
      await this.repositoryOf(ctx, AgentRunEntity).update(id, {
        status: AgentRunStatus.CANCELLED,
        finishedAt: new Date(),
      });
      this.logger.log(`run ${id}: cancelled, it wasn't live in this process`);
    } else this.logger.log(`run ${id}: cancel requested`);
  }

  /**
   * The run's stored messages after lastId, then its live events until it
   * finishes. Subscribes before reading, so nothing falls in between.
   */
  async *follow(ctx: AppContext, run: AgentRunEntity, lastId: number, signal: AbortSignal): AsyncGenerator<RunEvent> {
    const queue: RunEvent[] = [];
    let wake: (() => void) | undefined;
    const unsubscribe = this.runEvents.subscribe(run.id, (event) => {
      queue.push(event);
      wake?.();
    });
    const stop = () => wake?.();
    signal.addEventListener("abort", stop);

    try {
      const stored = await this.repositoryOf(ctx, AgentMessageEntity).find({
        where: { runId: run.id, id: MoreThan(lastId) },
        order: { id: "ASC" },
      });
      for (const message of stored) {
        lastId = message.id;
        yield { event: RunEventType.MESSAGE, data: { message } };
      }

      const current = await this.repositoryOf(ctx, AgentRunEntity).findOneByOrFail({ id: run.id });
      if (!unsubscribe || current.status !== AgentRunStatus.RUNNING) {
        yield { event: RunEventType.RUN_FINISHED, data: { run: current } };
        return;
      }

      while (!signal.aborted) {
        const event = queue.shift();
        if (!event) {
          await new Promise<void>((resolve) => (wake = resolve));
          continue;
        }
        if (event.event === RunEventType.MESSAGE && event.data.message.id <= lastId) continue;
        yield event;
        if (event.event === RunEventType.RUN_FINISHED) return;
      }
    } finally {
      unsubscribe?.();
      signal.removeEventListener("abort", stop);
    }
  }
}
