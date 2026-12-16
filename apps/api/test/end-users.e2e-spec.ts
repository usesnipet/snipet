import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";

import type { INestApplication } from "@nestjs/common";

// Runs against DATABASE_URL: use a dedicated database.
process.env.ROOT_USERNAME ||= "admin";
process.env.ROOT_PASSWORD ||= "e2e-root-password";
const { ApiModule } = await import("../src/roots/api.module.js");
const { AppContext } = await import("../src/common/context/app-context.js");
const { DEFAULT_TENANT_ID } = await import("../src/common/tenant/tenant-owned-entity.js");
const { MemoryProfileStore, MemoryScope } = await import("../src/core/store/memory-profile.store.js");
const { MessageStore } = await import("../src/core/store/message.store.js");
const { AgentMessageEntity } = await import("../src/modules/agent-session/agent-message.entity.js");
const { AgentRunEntity } = await import("../src/modules/agent-run/agent-run.entity.js");
const { AgentEntity } = await import("../src/modules/agent/agent.entity.js");
const { AgentSessionService } = await import("../src/modules/agent-session/agent-session.service.js");
const { AppEntity } = await import("../src/modules/app/app.entity.js");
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
    await dataSource.getRepository(AppEntity).insert({ id: appId, name: "E2E app", appKey: "web", config: {} });
  });

  afterAll(async () => {
    await dataSource.getRepository(AppEntity).delete(appId);
    await dataSource.getRepository(AgentEntity).delete(agentId);
    await app.close();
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
    await dataSource.getRepository(AgentRunEntity).insert({ id: runId, sessionId, status: "completed" as never });
    const messagesRepo = dataSource.getRepository(AgentMessageEntity);
    for (const { endUserId } of [ana, beto]) {
      await messagesRepo.insert({ sessionId, runId, endUserId, role: "user" as never, parts: [] });
    }
    const authorsOf = async () =>
      (await app.get(MessageStore).listRecent(ana, sessionId, 5)).map(({ author }) => author?.name);
    await expect(authorsOf()).resolves.toEqual(["Ana", "Beto"]);

    // The chat keeps the messages of someone deleted.
    await dataSource.getRepository(EndUserEntity).delete(beto.endUserId!);
    await expect(authorsOf()).resolves.toEqual(["Ana", undefined]);
  });
});
