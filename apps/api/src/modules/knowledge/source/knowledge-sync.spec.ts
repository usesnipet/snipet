import { AppContext } from "#src/common/context/app-context.js";
import { jest } from "@jest/globals";

import { KnowledgeSyncService } from "./knowledge-sync.service.js";

import type { SourceChanges } from "#src/core/knowledge/source.driver.js";
import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");
const anyDate = expect.any(Date) as unknown;

function setup({
  pages,
  listsEverything = true,
  isHealthy = true,
  locked = true,
}: {
  pages: SourceChanges[];
  listsEverything?: boolean;
  isHealthy?: boolean;
  locked?: boolean;
}) {
  const source = { id: "s1", knowledgeBaseId: "kb1", name: "docs", driver: "s3", config: {}, cursor: "stored" };
  const dueSources = [{ id: "s1" }, { id: "s2" }];
  const builder = {
    select: () => builder,
    addSelect: () => builder,
    where: () => builder,
    andWhere: () => builder,
    orderBy: () => builder,
    addOrderBy: () => builder,
    limit: () => builder,
    getOne: () => Promise.resolve(source),
    getMany: () => Promise.resolve(dueSources),
  };
  const sourceRepo = {
    createQueryBuilder: () => builder,
    update: jest.fn(() => Promise.resolve({ affected: 1 })),
  };
  const queries: { sql: string; params: unknown[] }[] = [];
  const manager = {
    getRepository: () => sourceRepo,
    query: jest.fn((sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return Promise.resolve([]);
    }),
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(manager),
    dataSource: {
      createQueryRunner: () => ({
        connect: () => Promise.resolve(),
        release: () => Promise.resolve(),
        query: (sql: string) => Promise.resolve(sql.includes("try_advisory") ? [{ locked }] : []),
      }),
    },
  };
  const remaining = [...pages];
  const changes = jest.fn((_options: unknown, _cursor: string | null) => Promise.resolve(remaining.shift()!));
  const checkHealth = jest.fn(() => Promise.resolve({ isHealthy, error: "access denied" }));
  const driverRegistry = {
    resolve: (_manifest: unknown, type: string) =>
      type === "healthCheck"
        ? { driver: { checkHealth }, options: {} }
        : { driver: { listsEverything, changes }, options: {} },
  };
  const manifestRegistry = { get: () => ({}) };
  const service = new KnowledgeSyncService(
    manager as unknown as EntityManager,
    driverRegistry as never,
    manifestRegistry as never,
  );
  const upserts = () => queries.filter((q) => q.sql.includes("INSERT INTO knowledge_documents"));
  const updates = () => queries.filter((q) => q.sql.startsWith("UPDATE knowledge_documents"));
  return { service, sourceRepo, changes, checkHealth, upserts, updates };
}

const item = (externalId: string, extra: object = {}) => ({ externalId, version: "v1", title: externalId, ...extra });

describe("KnowledgeSyncService", () => {
  it("a complete listing pages from the start, upserts each page and deletes what it didn't list", async () => {
    const { service, sourceRepo, changes, upserts, updates } = setup({
      pages: [
        { items: [item("a.md"), item("a.md", { version: "v2" })], cursor: "p2", hasMore: true },
        { items: [item("b.md")], cursor: null, hasMore: false },
      ],
    });
    await expect(service.sync(ctx, "s1")).resolves.toBe(true);
    expect(changes.mock.calls.map(([, cursor]) => cursor)).toEqual([null, "p2"]);
    const [first, second] = upserts();
    // The last listing of a repeated key wins.
    expect(JSON.parse(first.params[3] as string)).toEqual([{ externalId: "a.md", version: "v2", title: "a.md" }]);
    expect(JSON.parse(second.params[3] as string)).toEqual([{ externalId: "b.md", version: "v1", title: "b.md" }]);
    const [unlisted] = updates();
    expect(unlisted.sql).toContain(`"seenAt" < $3`);
    expect(unlisted.params).toEqual(["deleted", "s1", first.params[2]]);
    expect(sourceRepo.update).not.toHaveBeenCalledWith(
      "s1",
      expect.objectContaining({ cursor: expect.anything() as unknown }),
    );
    expect(sourceRepo.update).toHaveBeenLastCalledWith("s1", { lastSyncedAt: anyDate, lastSyncedError: null });
  });

  it("a change feed resumes from the stored cursor, saves the next one and deletes only what it says", async () => {
    const { service, sourceRepo, changes, upserts, updates } = setup({
      listsEverything: false,
      pages: [{ items: [item("a"), item("b", { deleted: true })], cursor: "next", hasMore: false }],
    });
    await service.sync(ctx, "s1");
    expect(changes).toHaveBeenCalledWith({}, "stored");
    expect(upserts()).toHaveLength(1);
    expect(updates()).toHaveLength(1);
    expect(updates()[0].params).toEqual(["deleted", "s1", ["b"]]);
    expect(sourceRepo.update).toHaveBeenCalledWith("s1", { cursor: "next" });
  });

  it("a failed health check is recorded and lists nothing", async () => {
    const { service, sourceRepo, changes } = setup({ pages: [], isHealthy: false });
    await service.sync(ctx, "s1");
    expect(changes).not.toHaveBeenCalled();
    expect(sourceRepo.update).toHaveBeenLastCalledWith("s1", {
      lastSyncedAt: anyDate,
      lastSyncedError: "health check failed: access denied",
    });
  });

  it("a listing that fails midway deletes nothing", async () => {
    const { service, sourceRepo, updates } = setup({
      pages: [{ items: [item("a")], cursor: null, hasMore: true }],
    });
    await service.sync(ctx, "s1");
    expect(updates()).toHaveLength(0);
    expect(sourceRepo.update).toHaveBeenLastCalledWith("s1", {
      lastSyncedAt: anyDate,
      lastSyncedError: "the source has more changes but gave no cursor",
    });
  });

  it("clears the request when the sync starts", async () => {
    const { service, sourceRepo } = setup({ pages: [{ items: [], cursor: null, hasMore: false }] });
    await service.sync(ctx, "s1");
    expect(sourceRepo.update).toHaveBeenNthCalledWith(1, "s1", { syncRequestedAt: null });
  });

  it("syncDue counts only the sources it synced", async () => {
    const synced = setup({
      pages: [
        { items: [], cursor: null, hasMore: false },
        { items: [], cursor: null, hasMore: false },
      ],
    });
    await expect(synced.service.syncDue(ctx, 10)).resolves.toBe(2);
    const locked = setup({ pages: [], locked: false });
    await expect(locked.service.syncDue(ctx, 10)).resolves.toBe(0);
  });

  it("skips a source another process is syncing", async () => {
    const { service, changes } = setup({ pages: [], locked: false });
    await expect(service.sync(ctx, "s1")).resolves.toBe(false);
    expect(changes).not.toHaveBeenCalled();
  });
});
