import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { HttpException, Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ThrottlerStorage } from "@nestjs/throttler";
import { BaseService } from "@snipet/server-common";
import { AgentRunStatus, RunEventType } from "@snipet/shared";
import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";
import { EntityManager, LessThan, QueryFailedError } from "typeorm";

import { AgentRunService } from "../agent-run/agent-run.service.js";
import { AgentSessionService } from "../agent-session/agent-session.service.js";
import { sessionTitleOf } from "../agent-session/session-title.js";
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

/** Sent when an end user goes over their runs per minute. */
const TOO_FAST_REPLY = "You're sending messages too fast. Please wait a minute and try again.";

/** Sent when the app already has all the runs it can have at once. */
const BUSY_REPLY = "I'm answering too many messages right now. Please try again in a moment.";

const MINUTE_MS = 60_000;

/** Postgres' unique violation: the message id was already taken. */
const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError && (error.driverError as { code?: string }).code === "23505";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const errorStack = (error: unknown) => (error instanceof Error ? error.stack : undefined);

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
 * app's agent in the chat's one session, the replies sent back through
 * the app's channel driver.
 */
@Injectable()
export class AppChannelService extends BaseService<AppContext> {
  private readonly logger = new Logger(AppChannelService.name);
  // ponytail: counted in this process, like the rate limits; share it once the API runs more than one.
  /** Messages being answered, by app id. */
  private readonly activeCounts = new Map<string, number>();

  constructor(
    manager: EntityManager,
    private readonly appService: AppService,
    private readonly agentRunService: AgentRunService,
    private readonly agentSessionService: AgentSessionService,
    private readonly endUserService: EndUserService,
    @Inject(ThrottlerStorage) private readonly throttlerStorage: ThrottlerStorage,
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
    if (!channel?.driver.verify || !channel.driver.parse) {
      // E.g. a deleted app whose webhook couldn't be removed.
      this.logger.debug(`app ${appId}: webhook call dropped, no such app with a webhook`);
      throw new NotFoundException("App not found");
    }
    const { app, driver, options } = channel;
    if (!channel.driver.verify(headers, this.appService.webhookSecretOf(ctx, app.id), options)) {
      this.logger.warn(`app ${app.id}: webhook call refused, invalid secret`);
      throw new UnauthorizedException("invalid webhook secret");
    }
    const messages = channel.driver.parse(body, options);
    if (!messages.length) this.logger.debug(`app ${app.id}: webhook call ignored, no message to answer`);
    for (const message of messages) await this.handle(ctx, { app, driver, options }, message);
  }

  /**
   * One message of a chat platform app, from its webhook or the gateway:
   * taken once, then answered in the background, so a webhook call returns
   * before the agent does.
   */
  async handle(ctx: AppContext, channel: AppChannel, message: InboundMessage): Promise<void> {
    const { app } = channel;
    const { externalUserId, chatId, name } = message;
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
      chatId,
      name,
    });
    if (!(await this.take(messageCtx, app.id, message.providerMessageId))) {
      this.logger.log(`app ${app.id}: message ${message.providerMessageId} dropped, already taken`);
      return;
    }
    void this.answerWithinLimits(messageCtx, endUserId, channel, message).catch((error: unknown) => {
      this.logger.error(
        `app ${app.id}: answering message ${message.providerMessageId} failed: ${errorMessage(error)}`,
        errorStack(error),
      );
    });
  }

  /** Daily: message ids old enough that no platform resends them. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async pruneInbound(): Promise<void> {
    const ctx = AppContext.create("cron:app-inbound-prune").unscoped();
    const startedAt = Date.now();
    await this.repositoryOf(ctx, AppInboundMessageEntity)
      .delete({ createdAt: LessThan(new Date(Date.now() - INBOUND_RETENTION_MS)) })
      .then(({ affected }) => {
        if (affected) this.logger.log(`pruned ${affected} inbound messages in ${Date.now() - startedAt}ms`);
      })
      .catch((error: unknown) => {
        this.logger.error(`pruning inbound messages failed: ${errorMessage(error)}`, errorStack(error));
      });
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

  /**
   * Answers the message unless its author, or the app as a whole, is over the
   * limit: anyone can write to a bot, and each run costs the tenant LLM calls.
   */
  private async answerWithinLimits(
    ctx: AppContext,
    endUserId: string,
    channel: AppChannel,
    message: InboundMessage,
  ): Promise<void> {
    const { app } = channel;
    if (!(await this.countHit(`chat-run:${endUserId}`, env.AGENT_RUNS_PER_END_USER_PER_MINUTE))) {
      this.logger.warn(`app ${app.id}: message ${message.providerMessageId} refused, end user ${endUserId} over limit`);
      // Said once a minute: a reply to each message would flood the chat too.
      if (await this.countHit(`chat-run-notice:${endUserId}`, 1)) await this.reply(channel, message, TOO_FAST_REPLY);
      return;
    }
    const activeCount = this.activeCounts.get(app.id) ?? 0;
    if (activeCount >= env.CONCURRENT_CHAT_RUNS_PER_APP) {
      this.logger.warn(`app ${app.id}: message ${message.providerMessageId} refused, ${activeCount} being answered`);
      return this.reply(channel, message, BUSY_REPLY);
    }
    this.activeCounts.set(app.id, activeCount + 1);
    try {
      await this.answer(ctx, channel, message);
    } finally {
      const remainingCount = this.activeCounts.get(app.id)! - 1;
      if (remainingCount) this.activeCounts.set(app.id, remainingCount);
      else this.activeCounts.delete(app.id);
    }
  }

  /** Counts one more hit on `key`; false when it's over `limit` for the minute. */
  private async countHit(key: string, limit: number): Promise<boolean> {
    const { isBlocked } = await this.throttlerStorage.increment(key, MINUTE_MS, limit, MINUTE_MS, "chat-run");
    return !isBlocked;
  }

  /** Sends text to the message's chat, quoting it. */
  private reply({ driver, options }: AppChannel, message: InboundMessage, text: string): Promise<void> {
    return driver.send(message.chatId, text, options, message.providerMessageId);
  }

  /**
   * Runs the message in the chat's session and sends each assistant text as
   * it's stored, quoting the message: others may be answered at the same time.
   */
  private async answer(ctx: AppContext, channel: AppChannel, message: InboundMessage): Promise<void> {
    const { app } = channel;
    const send = (text: string) => this.reply(channel, message, text);
    let run;
    try {
      run = await this.agentRunService.start(ctx, {
        // Without an agent, start says so.
        sessionId: app.agentId
          ? await this.agentSessionService.ensureChat(ctx, app.agentId, sessionTitleOf(message.text))
          : undefined,
        input: message.text,
      });
    } catch (error) {
      const failure = `app ${app.id}: starting a run for message ${message.providerMessageId} failed: ${errorMessage(error)}`;
      // A refusal (disabled agent, quota) is the tenant's to fix; anything else is ours.
      if (error instanceof HttpException) this.logger.warn(failure);
      else this.logger.error(failure, errorStack(error));
      return send(FAILED_REPLY);
    }
    this.logger.debug(
      `app ${app.id} (tenant ${app.tenantId}): message ${message.providerMessageId} in chat ${message.chatId} ` +
        `from end user ${ctx.endUserId} started run ${run.id}`,
    );

    // Outlives any request: nothing aborts it but the run finishing.
    let sentCount = 0;
    for await (const event of this.agentRunService.follow(ctx, run, 0, new AbortController().signal)) {
      if (event.event === RunEventType.MESSAGE) {
        const text = textOf(event.data.message);
        if (text) {
          await send(text);
          sentCount++;
        }
      } else if (event.event === RunEventType.RUN_FINISHED) {
        const { status } = event.data.run;
        const outcome = `app ${app.id}: run ${run.id} finished as ${status}, ${sentCount} texts sent`;
        if (status === AgentRunStatus.COMPLETED && sentCount) this.logger.debug(outcome);
        else this.logger.warn(outcome);
        if (status === AgentRunStatus.FAILED) await send(FAILED_REPLY);
      }
    }
  }
}
