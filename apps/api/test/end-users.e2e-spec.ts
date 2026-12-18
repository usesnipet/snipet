import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";

import type { INestApplication } from "@nestjs/common";

const { ApiModule } = await import("../src/roots/api.module.js");
const { AppContext } = await import("../src/common/context/app-context.js");
const { DEFAULT_TENANT_ID } = await import("../src/common/tenant/tenant-owned-entity.js");
const { MemoryProfileStore, MemoryScope } = await import("../src/core/store/memory-profile.store.js");
const { MessageStore } = await import("../src/core/store/message.store.js");
const { AgentMessageEntity } = await import("../src/modules/agent-session/agent-message.entity.js");
const { AgentRunner } = await import("../src/core/run/agent.runner.js");
const { AgentRunService } = await import("../src/modules/agent-run/agent-run.service.js");
const { AgentRunEntity } = await import("../src/modules/agent-run/agent-run.entity.js");
const { AgentEntity } = await import("../src/modules/agent/agent.entity.js");
const { AgentSessionService } = await import("../src/modules/agent-session/agent-session.service.js");
const { AppEntity } = await import("../src/modules/app/app.entity.js");
const { ApiKeyService } = await import("../src/modules/api-key/api-key.service.js");
const { EndUserEntity } = await import("../src/modules/end-user/end-user.entity.js");
const { EndUserService } = await import("../src/modules/end-user/end-user.service.js");

describe("End users (e2e)", () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const appId = randomUUID();
  const agentId = randomUUID();
  const ctx = AppContext.create("e2e:end-users").withTenant(DEFAULT_TENANT_ID);

  /** The context of a call the app's backend makes for `externalUserId`, or for itself. */
  const callerOf = async (externalUserId: string | null) =>
    ctx.withAuth({
      type: "apiKey",
      apiKey: { appId, tenantId: DEFAULT_TENANT_ID } as never,
      externalUserId,
      endUserId: externalUserId && (await app.get(EndUserService).ensure(ctx, { appId, externalId: externalUserId })),
    });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [ApiModule] }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    await dataSource.getRepository(AgentEntity).insert({ id: agentId, name: "E2E agent" });
    await dataSource
      .getRepository(AppEntity)
      .insert({ id: appId, name: "E2E app", appKey: "web", config: {}, agentId });
  });

  afterAll(async () => {
    await dataSource.getRepository(AppEntity).delete(appId);
    await dataSource.getRepository(AgentEntity).delete(agentId);
    await app.close();
  });

  it("issues API keys only for kinds of app that use them", async () => {
    const keyFor = async (appKey: string) => {
      const id = randomUUID();
      await dataSource.getRepository(AppEntity).insert({ id, name: appKey, appKey, config: {}, agentId });
      return app.get(ApiKeyService).create(ctx, { appId: id, name: "Key" });
    };
    for (const appKey of ["web", "backend"]) await expect(keyFor(appKey)).resolves.toHaveProperty("key");
    // Telegram: the gateway would try to connect a Discord one.
    await expect(keyFor("telegram")).rejects.toThrow("this app doesn't use API keys");
  });

  it("creates one row for simultaneous first requests, and keeps the last name given", async () => {
    const endUserService = app.get(EndUserService);
    const ensure = (name?: string) => endUserService.ensure(ctx, { appId, externalId: "ana", name });
    const ids = await Promise.all([ensure("Ana"), ensure("Ana"), ensure("Ana")]);
    expect(new Set(ids).size).toBe(1);
    await ensure("Ana Maria");
    await ensure();
    const rows = await dataSource.getRepository(EndUserEntity).findBy({ appId, externalId: "ana" });
    expect(rows.map((row) => row.name)).toEqual(["Ana Maria"]);
  });

  it("keeps sessions apart between end users and the app itself, and answers with the external id", async () => {
    const sessionService = app.get(AgentSessionService);
    const [ana, beto, itself] = await Promise.all([callerOf("ana"), callerOf("beto"), callerOf(null)]);
    const session = await sessionService.create(ana, { agentId, title: "Ana's" });
    expect(session).toMatchObject({ appId, userId: null, externalUserId: "ana" });

    const page = await sessionService.filter(ana, { take: 10, skip: 0 });
    expect(page.data).toEqual([expect.objectContaining({ id: session.id, externalUserId: "ana" })]);
    for (const other of [beto, itself]) {
      await expect(sessionService.findById(other, session.id)).rejects.toThrow("AgentSession not found");
      expect((await sessionService.filter(other, { take: 10, skip: 0 })).total).toBe(0);
    }
  });

  it("keeps a memory per end user, deleted with them", async () => {
    const memoryProfileStore = app.get(MemoryProfileStore);
    const [ana, beto] = await Promise.all([callerOf("ana"), callerOf("beto")]);
    const targetOf = (endUserId: string | null) => ({ agentId, userId: null, endUserId });
    await memoryProfileStore.update(ana, targetOf(ana.endUserId), MemoryScope.USER, () => "likes tea");
    await expect(memoryProfileStore.get(ana, targetOf(ana.endUserId))).resolves.toEqual([
      expect.objectContaining({ scope: MemoryScope.USER, content: "likes tea" }),
    ]);
    await expect(memoryProfileStore.get(beto, targetOf(beto.endUserId))).resolves.toEqual([]);

    await dataSource.getRepository(EndUserEntity).delete(ana.endUserId!);
    await expect(memoryProfileStore.get(ana, targetOf(ana.endUserId))).resolves.toEqual([]);
  });

  it("shares one session per chat, each message with its author", async () => {
    const sessionService = app.get(AgentSessionService);
    const writerIn = async (chatId: string, externalUserId: string, name: string) =>
      ctx.withAuth({
        type: "channel",
        app: { id: appId, tenantId: DEFAULT_TENANT_ID },
        externalUserId,
        endUserId: await app.get(EndUserService).ensure(ctx, { appId, externalId: externalUserId, name }),
        chatId,
        name,
      });
    const [ana, beto, anaInDm] = await Promise.all([
      writerIn("general", "dc:1", "Ana"),
      writerIn("general", "dc:2", "Beto"),
      writerIn("dm", "dc:1", "Ana"),
    ]);
    // Both first messages at once.
    const [sessionId, sameSessionId] = await Promise.all([
      sessionService.ensureChat(ana, agentId, "hi"),
      sessionService.ensureChat(beto, agentId, "hi"),
    ]);
    expect(sameSessionId).toBe(sessionId);
    await expect(sessionService.ensureChat(anaInDm, agentId, "hi")).resolves.not.toBe(sessionId);
    await expect(sessionService.findById(beto, sessionId)).resolves.toMatchObject({ externalUserId: null });
    for (const other of [anaInDm, await callerOf("dc:1"), await callerOf(null)]) {
      await expect(sessionService.findById(other, sessionId)).rejects.toThrow("AgentSession not found");
    }

    const runId = randomUUID();
    const run = await dataSource
      .getRepository(AgentRunEntity)
      .save({ id: runId, sessionId, status: "completed" as never });
    const messagesRepo = dataSource.getRepository(AgentMessageEntity);
    for (const { endUserId } of [ana, beto]) {
      await messagesRepo.insert({ sessionId, runId, endUserId, role: "user" as never, parts: [] });
    }
    const authorsOf = async () =>
      (await app.get(MessageStore).listRecent(ana, run, 5)).map(({ author }) => author?.name);
    await expect(authorsOf()).resolves.toEqual(["Ana", "Beto"]);

    // The chat keeps the messages of someone deleted.
    await dataSource.getRepository(EndUserEntity).delete(beto.endUserId!);
    await expect(authorsOf()).resolves.toEqual(["Ana", undefined]);
  });

  it("reads the finished runs grouped by run, then its own, and no other running one", async () => {
    const ana = await callerOf("ana");
    const { id: sessionId } = await app.get(AgentSessionService).create(ana, { agentId, title: "t" });
    const startRun = (status: string, minute: number) =>
      dataSource
        .getRepository(AgentRunEntity)
        .save({ id: randomUUID(), sessionId, status: status as never, createdAt: new Date(2026, 0, 1, 0, minute) });
    const first = await startRun("completed", 1);
    const second = await startRun("completed", 2);
    const own = await startRun("running", 3);
    // Started after it, and one of them already finished.
    const later = await startRun("completed", 4);
    const other = await startRun("running", 5);
    const say = (runId: string, text: string) =>
      dataSource
        .getRepository(AgentMessageEntity)
        .insert({ sessionId, runId, role: "user" as never, parts: [{ type: "text", text } as never] });
    // Interleaved, as overlapping runs store them.
    for (const [run, text] of [
      [first, "1a"],
      [second, "2a"],
      [own, "own"],
      [first, "1b"],
      [other, "other"],
      [later, "later"],
      [second, "2b"],
    ] as const)
      await say(run.id, text);

    const textsOf = async (previousRuns: number) =>
      (await app.get(MessageStore).listRecent(ana, own, previousRuns)).map(
        ({ parts }) => (parts[0] as { text: string }).text,
      );
    await expect(textsOf(5)).resolves.toEqual(["1a", "1b", "2a", "2b", "later", "own"]);
    await expect(textsOf(1)).resolves.toEqual(["later", "own"]);
  });

  it("runs a chat's messages at the same time, and anyone else's one at a time", async () => {
    const runService = app.get(AgentRunService);
    const [ana, sessionService] = [await callerOf("ana"), app.get(AgentSessionService)];
    const chat = ctx.withAuth({
      type: "channel",
      app: { id: appId, tenantId: DEFAULT_TENANT_ID },
      externalUserId: "ana",
      endUserId: ana.endUserId!,
      chatId: "parallel",
      name: null,
    });
    const startTwice = async (caller: typeof ana, sessionId: string) => {
      const started = await Promise.allSettled([1, 2].map(() => runService.start(caller, { sessionId, input: "hi" })));
      return started.map((result) => result.status).sort();
    };
    // The runs never end: the runner is the only thing that would finish them.
    const runner = app.get(AgentRunner);
    const run = runner.run.bind(runner);
    runner.run = () => Promise.resolve();
    try {
      const chatSessionId = await sessionService.ensureChat(chat, agentId, "hi");
      await expect(startTwice(chat, chatSessionId)).resolves.toEqual(["fulfilled", "fulfilled"]);
      const { id: ownSessionId } = await sessionService.create(ana, { agentId, title: "t" });
      await expect(startTwice(ana, ownSessionId)).resolves.toEqual(["fulfilled", "rejected"]);
    } finally {
      runner.run = run;
    }
  });
});
