import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaExceededException, QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { HEARTBEAT_STALE_SECS } from "#src/common/worker/heartbeat.js";
import { jest } from "@jest/globals";
import { KnowledgeSourceStatus } from "@snipet/shared";

import { KnowledgeSourceSyncWorker } from "./knowledge-source-sync.worker.js";

import type { KnowledgeSourceEntity } from "../knowledge-source.entity.js";
import type { SourceList } from "#src/core/knowledge/source.driver.js";
import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");
const anyDate = expect.any(Date) as unknown;
const source = { id: "s1", knowledgeBaseId: "kb1", name: "docs", driver: "s3", config: {} } as KnowledgeSourceEntity;
const whileSyncing = { id: "s1", status: KnowledgeSourceStatus.SYNCING };

function setup({
  pages = [],
  isHealthy = true,
  canList = true,
  claimed = [] as { id: string }[],
  quotaService = new QuotaService({} as never, new QuotaPolicy()),
  knownIds = [] as string[],
}: {
  pages?: (SourceList | Error)[];
  isHealthy?: boolean;
  canList?: boolean;
  claimed?: { id: string }[];
  quotaService?: Pick<QuotaService, "remaining" | "check">;
  knownIds?: string[];
}) {
  const sourceRepo = {
    update: jest.fn(() => Promise.resolve({ affected: 1 })),
    findOneBy: jest.fn(() => Promise.resolve(source)),
    // The source's documents already stored, for the quota.
    find: jest.fn(() => Promise.resolve(knownIds.map((externalId) => ({ externalId })))),
  };
  const queries: { sql: string; params: unknown[] }[] = [];
  const manager = {
    getRepository: () => sourceRepo,
    query: jest.fn((sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return Promise.resolve(sql.includes("UPDATE knowledge_sources") ? [claimed, claimed.length] : []);
    }),
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(manager),
  };
  const remaining = [...pages];
  const list = jest.fn((_options: unknown, _cursor: string | null) => {
    const page = remaining.shift()!;
    return page instanceof Error ? Promise.reject(page) : Promise.resolve(page);
  });
  const checkHealth = jest.fn(() => Promise.resolve({ isHealthy, error: "access denied" }));
  const driverRegistry = {
    resolve: (_manifest: unknown, type: string) =>
      type === "healthCheck"
        ? { driver: { checkHealth }, options: {} }
        : { driver: canList ? { list } : {}, options: {} },
  };
  const worker = new KnowledgeSourceSyncWorker(
    manager as unknown as EntityManager,
    driverRegistry as never,
    { get: () => ({}) } as never,
    quotaService as QuotaService,
  );
  const upserts = () => queries.filter((q) => q.sql.includes("INSERT INTO knowledge_documents"));
  const deletes = () => queries.filter((q) => q.sql.startsWith("UPDATE knowledge_documents"));
  return { worker, query: manager.query, sourceRepo, list, checkHealth, upserts, deletes };
}

const item = (externalId: string, extra: object = {}) => ({ externalId, version: "v1", title: externalId, ...extra });

describe("KnowledgeSourceSyncWorker", () => {
  it("lists every page from the start, upserts each one, deletes what it didn't list and ends synced", async () => {
    const { worker, sourceRepo, list, upserts, deletes } = setup({
      pages: [
        { items: [item("a.md"), item("a.md", { version: "v2" })], cursor: "p2" },
        { items: [item("b.md")], cursor: null },
      ],
    });
    await worker.sync(ctx, source);
    expect(list.mock.calls.map(([, cursor]) => cursor)).toEqual([null, "p2"]);
    const [first, second] = upserts();
    // The last listing of a repeated key wins.
    expect(JSON.parse(first.params[3] as string)).toEqual([{ externalId: "a.md", version: "v2", title: "a.md" }]);
    expect(JSON.parse(second.params[3] as string)).toEqual([{ externalId: "b.md", version: "v1", title: "b.md" }]);
    const [unlisted] = deletes();
    expect(unlisted.params).toEqual(["deleted", "s1", first.params[2]]);
    expect(sourceRepo.update).toHaveBeenCalledWith(whileSyncing, {
      status: KnowledgeSourceStatus.SYNCED,
      lastSyncedAt: anyDate,
      lastSyncedError: null,
    });
  });

  it("past the plan's documents, keeps the known ones and what fits, then fails with the plan's error", async () => {
    const message = "Your plan allows 2 knowledge documents. Upgrade to add more.";
    const quotaService = {
      remaining: () => Promise.resolve(1),
      check: () => Promise.reject(new QuotaExceededException(message, "knowledgeDocuments", 2)),
    };
    const { worker, sourceRepo, upserts, deletes } = setup({
      pages: [{ items: [item("a"), item("b"), item("c")], cursor: null }],
      quotaService,
      knownIds: ["a"],
    });
    await worker.sync(ctx, source);
    const [upsert] = upserts();
    expect((JSON.parse(upsert.params[3] as string) as { externalId: string }[]).map((i) => i.externalId)).toEqual([
      "a",
      "b",
    ]);
    expect(deletes()).toHaveLength(0);
    expect(sourceRepo.update).toHaveBeenCalledWith(whileSyncing, {
      status: KnowledgeSourceStatus.FAILED,
      lastSyncedAt: anyDate,
      lastSyncedError: message,
    });
  });

  it("a failed health check fails the source and lists nothing", async () => {
    const { worker, sourceRepo, list } = setup({ isHealthy: false });
    await worker.sync(ctx, source);
    expect(list).not.toHaveBeenCalled();
    expect(sourceRepo.update).toHaveBeenCalledWith(whileSyncing, {
      status: KnowledgeSourceStatus.FAILED,
      lastSyncedAt: anyDate,
      lastSyncedError: "health check failed: access denied",
    });
  });

  it("a listing that fails midway keeps the pages it saved and deletes nothing", async () => {
    const { worker, sourceRepo, upserts, deletes } = setup({
      pages: [{ items: [item("a")], cursor: "p2" }, new Error("throttled")],
    });
    await worker.sync(ctx, source);
    expect(upserts()).toHaveLength(1);
    expect(deletes()).toHaveLength(0);
    expect(sourceRepo.update).toHaveBeenCalledWith(
      whileSyncing,
      expect.objectContaining({ lastSyncedError: "throttled" }),
    );
  });

  it("a source that can't list (uploads) ends synced without touching its documents", async () => {
    const { worker, sourceRepo, upserts, deletes } = setup({ canList: false });
    await worker.sync(ctx, source);
    expect(upserts()).toHaveLength(0);
    expect(deletes()).toHaveLength(0);
    expect(sourceRepo.update).toHaveBeenCalledWith(whileSyncing, expect.objectContaining({ status: "synced" }));
  });

  it("a shutdown between pages puts the source back to pending", async () => {
    const { worker, sourceRepo, deletes } = setup({ pages: [{ items: [item("a")], cursor: "p2" }] });
    await worker.onApplicationShutdown();
    await worker.sync(ctx, source);
    expect(deletes()).toHaveLength(0);
    expect(sourceRepo.update).toHaveBeenCalledWith(whileSyncing, { status: KnowledgeSourceStatus.PENDING });
  });

  it("syncNext syncs the claimed source and says when there was none", async () => {
    const claimed = setup({ claimed: [{ id: "s1" }], pages: [{ items: [], cursor: null }] });
    await expect(claimed.worker.syncNext(ctx)).resolves.toBe(true);
    expect(claimed.sourceRepo.findOneBy).toHaveBeenCalledWith({ id: "s1" });
    const idle = setup({});
    await expect(idle.worker.syncNext(ctx)).resolves.toBe(false);
    expect(idle.sourceRepo.findOneBy).not.toHaveBeenCalled();
  });

  it("syncs left by a dead worker, their beats stale, fail", async () => {
    const { worker, query } = setup({});
    await worker.failInterrupted(ctx);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('"heartbeatAt" < now() - make_interval'), [
      KnowledgeSourceStatus.SYNCING,
      KnowledgeSourceStatus.FAILED,
      "Failed to sync",
      HEARTBEAT_STALE_SECS,
    ]);
  });
});
