import { AppContext } from "#src/common/context/app-context.js";
import { Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { BaseService } from "@snipet/server-common";
import { AgentRunStatus, RunEventType } from "@snipet/shared";
import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";
import { EntityManager, LessThan, QueryFailedError } from "typeorm";

import { AgentRunService } from "../agent-run/agent-run.service.js";
import { AgentSessionEntity } from "../agent-session/agent-session.entity.js";
import { ownedBy } from "../agent-session/agent-session.service.js";
import { AppService } from "../app/app.service.js";
import { EndUserService } from "../end-user/end-user.service.js";

import { AppInboundMessageEntity } from "./app-inbound-message.entity.js";

import type { InboundMessage } from "#src/core/app/driver.js";
import type { AgentMessage } from "@snipet/shared";
import type { AppChannel } from "../app/app.service.js";

/** How long a taken message id is kept: platforms resend for hours at most. */
const INBOUND_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Sent when a run fails: the error itself may hold details the end user shouldn't see. */
const FAILED_REPLY = "Sorry, I couldn't answer that. Please try again.";
/** Sent while the conversation's previous message, maybe someone else's, is still being answered. */
const BUSY_REPLY = "I'm still answering the previous message. Send this one again once I reply.";

/** Postgres' unique violation: the message id was already taken. */
const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError && (error.driverError as { code?: string }).code === "23505";

/** The text of an assistant message, or "" when it only calls tools. */
const textOf = (message: AgentMessage) =>
  message.role === LLMRole.ASSISTANT
    ? message.parts
        .flatMap((part) => (part.type === LLMMessagePartType.TEXT ? [part.text] : []))
        .join("")
        .trim()
    : "";

/**
 * Chat platform apps' messages: each verified, taken once, answered by the
 * app's agent in the end user's one session, the replies sent back through
 * the app's channel driver.
 */
@Injectable()
export class AppChannelService extends BaseService<AppContext> {
  private readonly logger = new Logger(AppChannelService.name);

  constructor(
    manager: EntityManager,
    private readonly appService: AppService,
    private readonly agentRunService: AgentRunService,
    private readonly endUserService: EndUserService,
  ) {
    super(manager);
  }

  /**
   * A webhook call: throws unless it came from the app's platform, then
   * handles each message it carries.
   */
  async receive(
    ctx: AppContext,
    appId: string,
    headers: Record<string, string | string[] | undefined>,
    body: unknown,
  ): Promise<void> {
    const channel = await this.appService.findChannel(ctx, appId);
    // A listening platform never posts: its messages come through the gateway.
    if (!channel?.driver.verify || !channel.driver.parse) throw new NotFoundException("App not found");
    const { app, driver, options } = channel;
    if (!channel.driver.verify(headers, this.appService.webhookSecretOf(ctx, app.id), options)) {
      throw new UnauthorizedException("invalid webhook secret");
    }
    for (const message of channel.driver.parse(body, options))
      await this.handle(ctx, { app, driver, options }, message);
  }

  /**
   * One message of a chat platform app, from its webhook or the gateway:
   * taken once, then answered in the background, so a webhook call returns
   * before the agent does.
   */
  async handle(ctx: AppContext, channel: AppChannel, message: InboundMessage): Promise<void> {
    const { app } = channel;
    const { externalUserId, name } = message;
    const endUserId = await this.endUserService.ensure(ctx.withTenant(app.tenantId), {
      appId: app.id,
      externalId: externalUserId,
      name,
    });
    const messageCtx = ctx.withAuth({
      type: "channel",
      app: { id: app.id, tenantId: app.tenantId },
      externalUserId,
      endUserId,
      name,
    });
    if (!(await this.take(messageCtx, app.id, message.providerMessageId))) return;
    void this.answer(messageCtx, channel, message).catch((error: unknown) => {
      this.logger.error(`app ${app.id}: answering a message failed: ${String(error)}`);
    });
  }

  /** Daily: message ids old enough that no platform resends them. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async pruneInbound(): Promise<void> {
    const ctx = AppContext.create("cron:app-inbound-prune").unscoped();
    await this.repositoryOf(ctx, AppInboundMessageEntity)
      .delete({ createdAt: LessThan(new Date(Date.now() - INBOUND_RETENTION_MS)) })
      .catch((error: unknown) => this.logger.error(`pruning inbound messages failed: ${String(error)}`));
  }

  /** Records the message id; false when it was already taken, so a redelivered copy is dropped. */
  private async take(ctx: AppContext, appId: string, providerMessageId: string): Promise<boolean> {
    try {
      await this.repositoryOf(ctx, AppInboundMessageEntity).insert({ appId, providerMessageId });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  /** Runs the message in the user's session and sends each assistant text as it's stored. */
  private async answer(ctx: AppContext, { app, driver, options }: AppChannel, message: InboundMessage): Promise<void> {
    const send = (text: string) => driver.send(message.chatId, text, options);
    let run;
    try {
      run = await this.agentRunService.start(ctx, {
        sessionId: await this.findSessionId(ctx, app.agentId),
        input: message.text,
      });
    } catch (error) {
      const isBusy = (error as { status?: number }).status === 409;
      if (!isBusy) this.logger.warn(`app ${app.id}: starting a run failed: ${String(error)}`);
      return send(isBusy ? BUSY_REPLY : FAILED_REPLY);
    }

    // Outlives any request: nothing aborts it but the run finishing.
    for await (const event of this.agentRunService.follow(ctx, run, 0, new AbortController().signal)) {
      if (event.event === RunEventType.MESSAGE) {
        const text = textOf(event.data.message);
        if (text) await send(text);
      } else if (event.event === RunEventType.RUN_FINISHED && event.data.run.status === AgentRunStatus.FAILED) {
        await send(FAILED_REPLY);
      }
    }
  }

  /** The user's latest session with the app's agent; undefined starts the first one. */
  private async findSessionId(ctx: AppContext, agentId: string | null): Promise<string | undefined> {
    if (!agentId) return undefined;
    const session = await this.repositoryOf(ctx, AgentSessionEntity).findOne({
      select: { id: true },
      where: { agentId, ...ownedBy(ctx) },
      order: { updatedAt: "DESC" },
    });
    return session?.id;
  }
}
