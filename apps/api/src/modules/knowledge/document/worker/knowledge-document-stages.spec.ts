import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { HEARTBEAT_STALE_SECS } from "#src/common/worker/heartbeat.js";
import { env } from "#src/env.js";
import { jest } from "@jest/globals";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { pointIdOf } from "../../vector/knowledge-vector.store.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import { KnowledgeDocumentCleanupWorker } from "./knowledge-document-cleanup.worker.js";
import { indexedTextOf, KnowledgeDocumentEmbedWorker, PROGRESS_BATCH } from "./knowledge-document-embed.worker.js";
import { KnowledgeDocumentExtractWorker } from "./knowledge-document-extract.worker.js";
import { extractLanesOf, MAX_ATTEMPTS } from "./knowledge-document-stage.worker.js";

import type { StageLane } from "./knowledge-document-stage.worker.js";
import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");

const MB = 2 ** 20;

/** A lane that takes files of 5 to 25 MB. */
const mediumLane = { minBytes: 5 * MB, maxBytes: 25 * MB, loops: 2 };

/** The document as each stage updates it: only while the stage still holds it. */
const extracting = { id: "d1", status: KnowledgeDocumentStatus.EXTRACTING };
const embedding = { id: "d1", status: KnowledgeDocumentStatus.EMBEDDING };

const knowledgeBase = {
  id: "kb1",
  llmConnectionId: "c1",
  embeddingModel: "m",
  embeddingDimensions: null,
  dimensions: 2,
};
const source = { id: "s1", driver: "upload", config: {} };
const document = {
  id: "d1",
  tenantId: "t1",
  knowledgeBaseId: "kb1",
  sourceId: "s1",
  externalId: "guide.md",
  title: "Guide",
  url: null,
  mimeType: null,
  size: null,
  attempts: 0,
} as unknown as KnowledgeDocumentEntity;

/** A staged chunk, as the extraction stores it. */
const staged = { position: 0, content: "run it", heading: "Setup", page: null };

/** A manager over fake repositories: documents, chunks, the base and the source, and the claim's raw query. */
function fakeManager(stagedChunks: object[] = []) {
  const documentRepo = {
    update: jest.fn((_where: unknown, _values: unknown) => Promise.resolve({ affected: 1 })),
    create: jest.fn((row: object) => row),
  };
  const chunkRepo = {
    find: jest.fn(() => Promise.resolve(stagedChunks)),
    insert: jest.fn((_rows: unknown) => Promise.resolve({})),
    delete: jest.fn((_where: unknown) => Promise.resolve({ affected: stagedChunks.length })),
  };
  const byEntity = new Map<unknown, object>([
    [KnowledgeDocumentEntity, documentRepo],
    [KnowledgeChunkEntity, chunkRepo],
    [KnowledgeBaseEntity, { findOneByOrFail: () => Promise.resolve(knowledgeBase) }],
    [KnowledgeSourceEntity, { findOneByOrFail: () => Promise.resolve(source) }],
  ]);
  const claimed: object[] = [];
  const manager = {
    getRepository: (entity: unknown) => byEntity.get(entity),
    query: jest.fn((sql: string, _params: unknown[]) =>
      Promise.resolve(sql.includes("pg_advisory_xact_lock") ? [] : [claimed.splice(0, 1), 0]),
    ),
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(manager),
  };
  /** The parameters of each claim query, the advisory lock left out. */
  const claimParams = () =>
    manager.query.mock.calls.filter(([sql]) => sql.includes("RETURNING")).map(([, params]) => params);
  return {
    manager: manager as unknown as EntityManager,
    query: manager.query,
    claimParams,
    documentRepo,
    chunkRepo,
    claimed,
  };
}

function setupExtract(
  file: { body: Buffer; mimeType: string | null } = { body: Buffer.from("# Setup\nrun it"), mimeType: null },
) {
  const fakes = fakeManager();
  const fetch = jest.fn(() => Promise.resolve(file));
  const registry = { get: () => ({ validateOptions: (o: unknown) => o, fetch }) };
  const worker = new KnowledgeDocumentExtractWorker(
    fakes.manager,
    registry as never,
    new QuotaService({} as never, new QuotaPolicy()),
  );
  return { ...fakes, worker, fetch };
}

/** `count` staged chunks with distinct text. */
function stagedChunks(count: number) {
  return Array.from({ length: count }, (_, i) => ({ ...staged, position: i, content: `part ${i}` }));
}

function setupEmbed(chunks: object[] = [staged]) {
  const fakes = fakeManager(chunks);
  /** The points stored so far, by id: what vectorsOf finds. */
  const stored = new Map<string, number[]>();
  const vectorStore = {
    vectorsOf: jest.fn((_ctx: unknown, _kb: unknown, ids: string[]) =>
      Promise.resolve(new Map(ids.filter((id) => stored.has(id)).map((id) => [id, stored.get(id)!]))),
    ),
    upsertPoints: jest.fn(
      (_ctx: unknown, _kb: unknown, _document: unknown, points: { id: string; vector: number[] }[]) => {
        for (const point of points) stored.set(point.id, point.vector);
        return Promise.resolve();
      },
    ),
    deleteStalePoints: jest.fn((_ctx: unknown, _kb: unknown, _documentId: string, _keptIds: string[]) =>
      Promise.resolve(),
    ),
  };
  const llmConnectionService = {
    embed: jest.fn((_ctx: unknown, _target: unknown, inputs: string[]) =>
      Promise.resolve({ vectors: inputs.map(() => [0.1, 0.2]) }),
    ),
  };
  const worker = new KnowledgeDocumentEmbedWorker(fakes.manager, vectorStore as never, llmConnectionService as never);
  return { ...fakes, worker, vectorStore, stored, llmConnectionService };
}

describe("KnowledgeDocumentExtractWorker", () => {
  it("stages the file's chunks and marks the document extracted, its tries reset for the embedding", async () => {
    const { worker, documentRepo, chunkRepo } = setupExtract();
    await worker.run(ctx, { ...document, attempts: 2 });
    expect(documentRepo.update).toHaveBeenCalledWith(extracting, {
      status: KnowledgeDocumentStatus.EXTRACTED,
      mimeType: null,
      chunksTotal: 1,
      chunksEmbedded: 0,
      attempts: 0,
      error: null,
    });
    expect(chunkRepo.delete).toHaveBeenCalledWith({ documentId: "d1" });
    expect(chunkRepo.insert).toHaveBeenCalledWith([{ tenantId: "t1", documentId: "d1", ...staged }]);
  });

  it("stages nothing when a sync or delete changed the document meanwhile", async () => {
    const { worker, documentRepo, chunkRepo } = setupExtract();
    documentRepo.update.mockResolvedValueOnce({ affected: 0 });
    await worker.run(ctx, document);
    expect(chunkRepo.insert).not.toHaveBeenCalled();
  });

  it("an unreadable file fails at once, without retries", async () => {
    const { worker, documentRepo, chunkRepo } = setupExtract({ body: Buffer.from("x"), mimeType: "image/png" });
    await worker.run(ctx, { ...document, externalId: "photo.png" });
    expect(chunkRepo.insert).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      extracting,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a file listed larger than the limit fails at once, without being fetched", async () => {
    const { worker, documentRepo, fetch } = setupExtract();
    await worker.run(ctx, { ...document, size: (env.KNOWLEDGE_MAX_FILE_MB + 1) * 1024 * 1024 });
    expect(fetch).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      extracting,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a fetched file larger than the limit fails at once when the source listed no size", async () => {
    const { worker, documentRepo, chunkRepo } = setupExtract({
      body: Buffer.alloc((env.KNOWLEDGE_MAX_FILE_MB + 1) * 1024 * 1024),
      mimeType: "text/markdown",
    });
    await worker.run(ctx, document);
    expect(chunkRepo.insert).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      extracting,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a transient failure goes back to pending until the last attempt, then fails and drops its chunks", async () => {
    const { worker, documentRepo, chunkRepo, fetch } = setupExtract();
    fetch.mockRejectedValue(new Error("source down"));
    await worker.run(ctx, document);
    expect(documentRepo.update).toHaveBeenLastCalledWith(extracting, {
      status: KnowledgeDocumentStatus.PENDING,
      attempts: 1,
      error: "source down",
    });
    expect(chunkRepo.delete).not.toHaveBeenCalled();
    await worker.run(ctx, { ...document, attempts: MAX_ATTEMPTS - 1 });
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      extracting,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED }),
    );
    expect(chunkRepo.delete).toHaveBeenCalledWith({ documentId: "d1" });
  });

  it("claims a pending document as extracting for a lane, with its bigint size as a number", async () => {
    const { worker, claimParams, claimed } = setupExtract();
    claimed.push({ ...document, size: "2048" });
    await expect(worker.claim(ctx, mediumLane)).resolves.toEqual(expect.objectContaining({ size: 2048 }));
    expect(claimParams()[0]).toEqual([
      KnowledgeDocumentStatus.PENDING,
      KnowledgeDocumentStatus.EXTRACTING,
      env.KNOWLEDGE_TENANT_CONCURRENCY ?? null,
      5 * MB,
      25 * MB,
      env.KNOWLEDGE_MAX_FILE_MB * MB,
    ]);
  });

  it("each extraction lane takes files from the previous lane's size up to its own", () => {
    expect(
      extractLanesOf([
        { maxMb: 5, loops: 6 },
        { maxMb: 25, loops: 2 },
        { maxMb: 50, loops: 1 },
      ]),
    ).toEqual([
      { minBytes: 0, maxBytes: 5 * MB, loops: 6 },
      { minBytes: 5 * MB, maxBytes: 25 * MB, loops: 2 },
      { minBytes: 25 * MB, maxBytes: 50 * MB, loops: 1 },
    ]);
  });

  it("the default lanes take the largest file allowed", () => {
    expect(extractLanesOf(env.KNOWLEDGE_EXTRACT_LANES).at(-1)!.maxBytes).toBeGreaterThanOrEqual(
      env.KNOWLEDGE_MAX_FILE_MB * MB,
    );
  });

  it("documents left extracting by a dead worker, their beats stale, go back to pending", async () => {
    const { worker, query } = setupExtract();
    await worker.resetInterrupted(ctx);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('"heartbeatAt" < now() - make_interval'), [
      KnowledgeDocumentStatus.EXTRACTING,
      KnowledgeDocumentStatus.PENDING,
      HEARTBEAT_STALE_SECS,
    ]);
  });

  it("a claim starts the document's heartbeat", async () => {
    const { worker, query } = setupExtract();
    await worker.claim(ctx, mediumLane);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('"heartbeatAt" = now()'), expect.any(Array));
  });
});

describe("KnowledgeDocumentEmbedWorker", () => {
  it("embeds the staged chunks with title and heading, stores the points, drops the stale ones and the chunks", async () => {
    const { worker, documentRepo, chunkRepo, vectorStore, llmConnectionService } = setupEmbed();
    await worker.run(ctx, document);
    const indexedText = indexedTextOf("Guide", "Setup", "run it");
    expect(indexedText).toBe("Guide > Setup\n\nrun it");
    const id = pointIdOf("d1", indexedText, 0);
    expect(chunkRepo.find).toHaveBeenCalledWith({ where: { documentId: "d1" }, order: { position: "ASC" } });
    expect(llmConnectionService.embed).toHaveBeenCalledWith(ctx, { connectionId: "c1", model: "m" }, [indexedText], {
      dimensions: undefined,
      purpose: "document",
    });
    expect(vectorStore.upsertPoints).toHaveBeenCalledWith(ctx, knowledgeBase, document, [
      { id, ...staged, indexedText, vector: [0.1, 0.2] },
    ]);
    expect(vectorStore.deleteStalePoints).toHaveBeenCalledWith(ctx, knowledgeBase, "d1", [id]);
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      embedding,
      expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED, attempts: 0, error: null }),
    );
    expect(chunkRepo.delete).toHaveBeenCalledWith({ documentId: "d1" });
  });

  it("stores the points and records the progress a batch at a time", async () => {
    const total = PROGRESS_BATCH * 2 + 22;
    const { worker, documentRepo, vectorStore, llmConnectionService } = setupEmbed(stagedChunks(total));
    await worker.run(ctx, document);
    const progress = documentRepo.update.mock.calls.map(([, values]) => values as Record<string, unknown>);
    expect(progress[0]).toEqual({ chunksTotal: total, chunksEmbedded: 0 });
    expect(llmConnectionService.embed).toHaveBeenCalledTimes(3);
    expect(vectorStore.upsertPoints).toHaveBeenCalledTimes(3);
    expect(progress.slice(1, -1)).toEqual([
      { chunksEmbedded: PROGRESS_BATCH },
      { chunksEmbedded: PROGRESS_BATCH * 2 },
      { chunksEmbedded: total },
    ]);
    expect(progress.at(-1)).toEqual(expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED }));
  });

  it("reuses the vector of a chunk whose point exists and embeds only the others", async () => {
    const { worker, stored, vectorStore, llmConnectionService } = setupEmbed(stagedChunks(2));
    const [kept, changed] = ["part 0", "part 1"].map((content) => indexedTextOf("Guide", "Setup", content));
    stored.set(pointIdOf("d1", kept, 0), [0.9, 0.1]);
    await worker.run(ctx, document);
    expect(llmConnectionService.embed).toHaveBeenCalledWith(ctx, expect.anything(), [changed], expect.anything());
    const points = vectorStore.upsertPoints.mock.calls[0][3];
    expect(points.map((point) => point.vector)).toEqual([
      [0.9, 0.1],
      [0.1, 0.2],
    ]);
  });

  it("a retry embeds only the batches the failed try didn't store", async () => {
    const total = PROGRESS_BATCH + 10;
    const { worker, documentRepo, llmConnectionService } = setupEmbed(stagedChunks(total));
    llmConnectionService.embed.mockImplementationOnce((_ctx, _target, inputs) =>
      Promise.resolve({ vectors: inputs.map(() => [0.1, 0.2]) }),
    );
    llmConnectionService.embed.mockRejectedValueOnce(new Error("provider down"));
    await worker.run(ctx, document);
    expect(documentRepo.update).toHaveBeenLastCalledWith(embedding, expect.objectContaining({ attempts: 1 }));
    llmConnectionService.embed.mockClear();
    await worker.run(ctx, { ...document, attempts: 1 });
    expect(llmConnectionService.embed).toHaveBeenCalledTimes(1);
    expect(llmConnectionService.embed.mock.calls[0][2]).toHaveLength(10);
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      embedding,
      expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED }),
    );
  });

  it("a failure goes back to extracted, never refetching the file, until the last attempt", async () => {
    const { worker, documentRepo, chunkRepo, llmConnectionService } = setupEmbed();
    llmConnectionService.embed.mockRejectedValue(new Error("provider down"));
    await worker.run(ctx, document);
    expect(documentRepo.update).toHaveBeenLastCalledWith(embedding, {
      status: KnowledgeDocumentStatus.EXTRACTED,
      attempts: 1,
      error: "provider down",
    });
    expect(chunkRepo.delete).not.toHaveBeenCalled();
    await worker.run(ctx, { ...document, attempts: MAX_ATTEMPTS - 1 });
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      embedding,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED }),
    );
    expect(chunkRepo.delete).toHaveBeenCalledWith({ documentId: "d1" });
  });

  it("refuses vectors of the wrong size", async () => {
    const { worker, documentRepo, vectorStore, llmConnectionService } = setupEmbed();
    llmConnectionService.embed.mockResolvedValueOnce({ vectors: [[1, 2, 3]] });
    await worker.run(ctx, document);
    expect(vectorStore.upsertPoints).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      embedding,
      expect.objectContaining({ error: "the model returned 3 dimensions, the base has 2" }),
    );
  });

  it("stopping between batches queues the document again, no try spent", async () => {
    const { worker, documentRepo, vectorStore } = setupEmbed();
    await worker.onApplicationShutdown();
    await worker.run(ctx, document);
    expect(vectorStore.upsertPoints).not.toHaveBeenCalled();
    expect(vectorStore.deleteStalePoints).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenLastCalledWith(embedding, { status: KnowledgeDocumentStatus.EXTRACTED });
  });

  it("embeds the document it claimed and says when there was none", async () => {
    const { worker, claimParams, vectorStore, claimed } = setupEmbed();
    claimed.push(document);
    const [lane] = (worker as unknown as { lanes: StageLane[] }).lanes;
    await expect(worker.next(ctx, lane)).resolves.toBe(true);
    // No file in memory: one lane of any size.
    expect(claimParams()[0].slice(0, 5)).toEqual([
      KnowledgeDocumentStatus.EXTRACTED,
      KnowledgeDocumentStatus.EMBEDDING,
      env.KNOWLEDGE_TENANT_CONCURRENCY ?? null,
      0,
      null,
    ]);
    expect(vectorStore.upsertPoints).toHaveBeenCalledTimes(1);
    await expect(worker.next(ctx, lane)).resolves.toBe(false);
    expect(vectorStore.upsertPoints).toHaveBeenCalledTimes(1);
  });

  it("documents left embedding by a dead worker, their beats stale, go back to extracted", async () => {
    const { worker, query } = setupEmbed();
    await worker.resetInterrupted(ctx);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('"heartbeatAt" < now() - make_interval'), [
      KnowledgeDocumentStatus.EMBEDDING,
      KnowledgeDocumentStatus.EXTRACTED,
      HEARTBEAT_STALE_SECS,
    ]);
  });
});

describe("KnowledgeDocumentCleanupWorker.removeOrphans", () => {
  it("removes the points of bases and sources Postgres no longer has", async () => {
    // kb1 exists with source s1; kb-gone was deleted; s-gone was a source of kb1.
    const vectorStore = {
      collectionSizes: jest.fn(() => Promise.resolve([2])),
      knowledgeBaseIdsIn: jest.fn(() => Promise.resolve(["kb1", "kb-gone"])),
      sourceIdsOf: jest.fn(() => Promise.resolve(["s1", "s-gone"])),
      deleteKnowledgeBase: jest.fn(() => Promise.resolve()),
      deleteSource: jest.fn(() => Promise.resolve()),
    };
    const byEntity = new Map<unknown, object>([
      [KnowledgeBaseEntity, { find: () => Promise.resolve([{ id: "kb1", dimensions: 2 }]) }],
      [KnowledgeSourceEntity, { find: () => Promise.resolve([{ id: "s1" }]) }],
    ]);
    const manager = { getRepository: (entity: unknown) => byEntity.get(entity) } as unknown as EntityManager;
    const service = new KnowledgeDocumentCleanupWorker(manager, vectorStore as never);
    await expect(service.removeOrphans(ctx)).resolves.toBe(2);
    expect(vectorStore.deleteKnowledgeBase).toHaveBeenCalledWith(ctx, { id: "kb-gone", dimensions: 2 });
    expect(vectorStore.deleteSource).toHaveBeenCalledWith(ctx, { id: "kb1", dimensions: 2 }, "s-gone");
  });
});
