import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { ThrottlerStorageService } from "@nestjs/throttler";
import { AgentRunStatus, RunEventType } from "@snipet/shared";
import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";
import { QueryFailedError } from "typeorm";

import { AppChannelService } from "./app-channel.service.js";

import type { ChannelDriver, InboundMessage } from "#src/core/app/driver.js";
import type { RunEvent } from "@snipet/shared";
import type { EntityManager } from "typeorm";
import type { AgentRunService } from "../agent-run/agent-run.service.js";
import type { AgentSessionService } from "../agent-session/agent-session.service.js";
import type { AppEntity } from "../app/app.entity.js";
import type { AppService } from "../app/app.service.js";
import type { EndUserService } from "../end-user/end-user.service.js";

const app = { id: "app-1", tenantId: "tenant-1", agentId: "agent-1", appKey: "chat", config: {} } as AppEntity;
const inbound: InboundMessage = {
  providerMessageId: "7",
  chatId: "42",
  externalUserId: "tg:99",
  name: "Ada",
  text: "hi",
};

const assistantSays = (text: string): RunEvent => ({
  event: RunEventType.MESSAGE,
  data: { message: { role: LLMRole.ASSISTANT, parts: [{ type: LLMMessagePartType.TEXT, text }] } as never },
});
const finished = (status: AgentRunStatus): RunEvent => ({
  event: RunEventType.RUN_FINISHED,
  data: { run: { status } as never },
});

/** The service on stand-ins; `startError` is what starting the run throws, and runs finish once `untilFinish` does. */
function setup({
  events = [assistantSays("hello!"), finished(AgentRunStatus.COMPLETED)],
  startError,
  untilFinish,
}: { events?: RunEvent[]; startError?: Error; untilFinish?: Promise<void> } = {}) {
  const takenIds = new Set<string>();
  const sent: string[] = [];
  const quoted: (string | undefined)[] = [];
  let resolveSent!: () => void;
  const sentOnce = new Promise<void>((resolve) => (resolveSent = resolve));
  const starts: { sessionId?: string; input: string }[] = [];

  const repo = {
    insert: ({ providerMessageId }: { providerMessageId: string }) => {
      if (takenIds.has(providerMessageId)) {
        return Promise.reject(new QueryFailedError("insert", [], Object.assign(new Error("dup"), { code: "23505" })));
      }
      takenIds.add(providerMessageId);
      return Promise.resolve({});
    },
  };
  const driver = {
    verify: (headers: Record<string, unknown>) => headers.secret === "s",
    parse: () => [inbound],
    send: (_chatId: string, text: string, _options: unknown, replyTo?: string) => {
      sent.push(text);
      quoted.push(replyTo);
      resolveSent();
      return Promise.resolve();
    },
  } as unknown as ChannelDriver;
  const appService = {
    findChannel: () => Promise.resolve({ app, driver, options: {} }),
    webhookSecretOf: () => "s",
  } as unknown as AppService;
  const agentRunService = {
    start: (_ctx: AppContext, dto: { sessionId?: string; input: string }) => {
      starts.push(dto);
      return startError ? Promise.reject(startError) : Promise.resolve({ id: "run-1" });
    },
    follow: async function* () {
      await untilFinish;
      yield* events;
    },
  } as unknown as AgentRunService;

  const agentSessionService = {
    ensureChat: (ctx: AppContext) => Promise.resolve(`session-of-${ctx.chatId}`),
  } as unknown as AgentSessionService;
  const endUserService = {
    ensure: (_ctx: AppContext, { externalId }: { externalId: string }) => Promise.resolve(`end-user-of-${externalId}`),
  } as unknown as EndUserService;
  const manager = { getRepository: () => repo } as unknown as EntityManager;
  const service = new AppChannelService(
    manager,
    appService,
    agentRunService,
    agentSessionService,
    endUserService,
    new ThrottlerStorageService(),
  );
  const channel = { app, driver, options: {} };
  return { service, channel, sent, quoted, sentOnce, starts };
}

const ctx = AppContext.create("test");

describe("AppChannelService.receive", () => {
  it("answers in the chat's session and sends the agent's text back", async () => {
    const { service, sent, sentOnce, starts } = setup();

    await service.receive(ctx, app.id, { secret: "s" }, {});
    await sentOnce;

    expect(starts).toEqual([{ sessionId: "session-of-42", input: "hi" }]);
    expect(sent).toEqual(["hello!"]);
  });

  it("answers a redelivered message once", async () => {
    const { service, sentOnce, starts } = setup();

    await service.receive(ctx, app.id, { secret: "s" }, {});
    await service.receive(ctx, app.id, { secret: "s" }, {});
    await sentOnce;

    expect(starts).toHaveLength(1);
  });

  it("refuses a call without the app's secret", async () => {
    const { service, starts } = setup();

    await expect(service.receive(ctx, app.id, { secret: "x" }, {})).rejects.toThrow("invalid webhook secret");
    expect(starts).toHaveLength(0);
  });

  it("says so when the run fails, without its error", async () => {
    const { service, sent, sentOnce } = setup({ events: [finished(AgentRunStatus.FAILED)] });

    await service.receive(ctx, app.id, { secret: "s" }, {});
    await sentOnce;

    expect(sent).toEqual(["Sorry, I couldn't answer that. Please try again."]);
  });

  it("says so when the run can't start, quoting the message", async () => {
    const { service, sent, quoted, sentOnce } = setup({ startError: new Error("agent is disabled") });

    await service.receive(ctx, app.id, { secret: "s" }, {});
    await sentOnce;

    expect(sent).toEqual(["Sorry, I couldn't answer that. Please try again."]);
    expect(quoted).toEqual([inbound.providerMessageId]);
  });
});

/** Lets the answers started in the background get as far as they can. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("AppChannelService.handle limits", () => {
  it("refuses an end user over their runs per minute, saying so once", async () => {
    const { service, channel, sent, starts } = setup({ events: [] });
    const limit = env.AGENT_RUNS_PER_END_USER_PER_MINUTE;

    for (let i = 0; i < limit + 3; i++) await service.handle(ctx, channel, { ...inbound, providerMessageId: `a${i}` });
    await settle();

    expect(starts).toHaveLength(limit);
    expect(sent).toEqual(["You're sending messages too fast. Please wait a minute and try again."]);

    await service.handle(ctx, channel, { ...inbound, providerMessageId: "b", externalUserId: "tg:100" });
    await settle();
    expect(starts).toHaveLength(limit + 1);
  });

  it("refuses messages over the app's runs at once, until some finish", async () => {
    let finish!: () => void;
    const untilFinish = new Promise<void>((resolve) => (finish = resolve));
    const { service, channel, sent, starts } = setup({ events: [], untilFinish });
    const limit = env.CONCURRENT_CHAT_RUNS_PER_APP;
    // Each from someone else, so only the app's limit counts.
    const messageOf = (i: number) => ({ ...inbound, providerMessageId: `${i}`, externalUserId: `tg:${i}` });

    for (let i = 0; i <= limit; i++) await service.handle(ctx, channel, messageOf(i));
    await settle();
    expect(starts).toHaveLength(limit);
    expect(sent).toEqual(["I'm answering too many messages right now. Please try again in a moment."]);

    finish();
    await settle();
    await service.handle(ctx, channel, messageOf(limit + 1));
    await settle();
    expect(starts).toHaveLength(limit + 1);
  });
});
