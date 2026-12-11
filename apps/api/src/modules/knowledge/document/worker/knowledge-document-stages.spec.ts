import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { jest } from "@jest/globals";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { BM25_OPTIONS, KnowledgeVectorStore, pointIdOf } from "../../vector/knowledge-vector.store.js";
import { KnowledgeChunkEntity } from "../knowledge-chunk.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import { KnowledgeDocumentCleanupWorker } from "./knowledge-document-cleanup.worker.js";
import { indexedTextOf, KnowledgeDocumentEmbedWorker, PROGRESS_BATCH } from "./knowledge-document-embed.worker.js";
import { KnowledgeDocumentExtractWorker } from "./knowledge-document-extract.worker.js";
import { MAX_ATTEMPTS } from "./knowledge-document-stage.worker.js";

import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");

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
const staged = { content: "run it", heading: "Setup", page: null };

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
    query: jest.fn((_sql: string, _params: unknown[]) => Promise.resolve([claimed.splice(0, 1), 0])),
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(manager),
  };
  return { manager: manager as unknown as EntityManager, query: manager.query, documentRepo, chunkRepo, claimed };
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

function setupEmbed(stagedChunks: object[] = [staged]) {
  const fakes = fakeManager(stagedChunks);
  const vectorStore = { upsertDocument: jest.fn(() => Promise.resolve()) };
  const llmConnectionService = {
    embed: jest.fn((_ctx: unknown, _target: unknown, inputs: string[]) =>
      Promise.resolve({ vectors: inputs.map(() => [0.1, 0.2]) }),
    ),
  };
  const worker = new KnowledgeDocumentEmbedWorker(
    fakes.manager,
    vectorStore as unknown as KnowledgeVectorStore,
    llmConnectionService as never,
  );
  return { ...fakes, worker, vectorStore, llmConnectionService };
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
    expect(chunkRepo.insert).toHaveBeenCalledWith([{ tenantId: "t1", documentId: "d1", position: 0, ...staged }]);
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

  it("claims a pending document as extracting, with its bigint size as a number", async () => {
    const { worker, query, claimed } = setupExtract();
    claimed.push({ ...document, size: "2048" });
    await expect(worker.claim(ctx)).resolves.toEqual(expect.objectContaining({ size: 2048 }));
    expect(query.mock.calls[0][1]).toEqual([KnowledgeDocumentStatus.PENDING, KnowledgeDocumentStatus.EXTRACTING]);
  });

  it("documents left extracting by a dead worker go back to pending on boot", async () => {
    const { worker, documentRepo } = setupExtract();
    await worker.resetInterrupted(ctx);
    expect(documentRepo.update).toHaveBeenCalledWith(
      { status: KnowledgeDocumentStatus.EXTRACTING },
      { status: KnowledgeDocumentStatus.PENDING },
    );
  });
});

describe("KnowledgeDocumentEmbedWorker", () => {
  it("embeds the staged chunks with title and heading, stores the points, drops the chunks and marks it indexed", async () => {
    const { worker, documentRepo, chunkRepo, vectorStore, llmConnectionService } = setupEmbed();
    await worker.run(ctx, document);
    const indexedText = indexedTextOf("Guide", "Setup", "run it");
    expect(indexedText).toBe("Guide > Setup\n\nrun it");
    expect(chunkRepo.find).toHaveBeenCalledWith({ where: { documentId: "d1" }, order: { position: "ASC" } });
    expect(llmConnectionService.embed).toHaveBeenCalledWith(ctx, { connectionId: "c1", model: "m" }, [indexedText], {
      dimensions: undefined,
      purpose: "document",
    });
    expect(vectorStore.upsertDocument).toHaveBeenCalledWith(ctx, knowledgeBase, document, [
      { ...staged, indexedText, vector: [0.1, 0.2] },
    ]);
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      embedding,
      expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED, attempts: 0, error: null }),
    );
    expect(chunkRepo.delete).toHaveBeenCalledWith({ documentId: "d1" });
  });

  it("records the embedding's progress, a batch at a time", async () => {
    const total = PROGRESS_BATCH * 2 + 22;
    const { worker, documentRepo, llmConnectionService } = setupEmbed(Array.from({ length: total }, () => staged));
    await worker.run(ctx, document);
    const progress = documentRepo.update.mock.calls.map(([, values]) => values as Record<string, unknown>);
    expect(progress[0]).toEqual({ chunksTotal: total, chunksEmbedded: 0 });
    expect(llmConnectionService.embed).toHaveBeenCalledTimes(3);
    expect(progress.slice(1, -1)).toEqual([
      { chunksEmbedded: PROGRESS_BATCH },
      { chunksEmbedded: PROGRESS_BATCH * 2 },
      { chunksEmbedded: total },
    ]);
    expect(progress.at(-1)).toEqual(expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED }));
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
    expect(vectorStore.upsertDocument).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      embedding,
      expect.objectContaining({ error: "the model returned 3 dimensions, the base has 2" }),
    );
  });

  it("stopping between batches queues the document again, no try spent", async () => {
    const { worker, documentRepo, vectorStore } = setupEmbed();
    await worker.onApplicationShutdown();
    await worker.run(ctx, document);
    expect(vectorStore.upsertDocument).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenLastCalledWith(embedding, { status: KnowledgeDocumentStatus.EXTRACTED });
  });

  it("embeds the document it claimed and says when there was none", async () => {
    const { worker, query, vectorStore, claimed } = setupEmbed();
    claimed.push(document);
    await expect(worker.next(ctx)).resolves.toBe(true);
    expect(query.mock.calls[0][1]).toEqual([KnowledgeDocumentStatus.EXTRACTED, KnowledgeDocumentStatus.EMBEDDING]);
    expect(vectorStore.upsertDocument).toHaveBeenCalledTimes(1);
    await expect(worker.next(ctx)).resolves.toBe(false);
    expect(vectorStore.upsertDocument).toHaveBeenCalledTimes(1);
  });

  it("documents left embedding by a dead worker go back to extracted on boot", async () => {
    const { worker, documentRepo } = setupEmbed();
    await worker.resetInterrupted(ctx);
    expect(documentRepo.update).toHaveBeenCalledWith(
      { status: KnowledgeDocumentStatus.EMBEDDING },
      { status: KnowledgeDocumentStatus.EXTRACTED },
    );
  });
});

describe("KnowledgeVectorStore.upsertDocument", () => {
  it("writes deterministic points with the tenant, then drops the positions past the end", async () => {
    const store = new KnowledgeVectorStore();
    const qdrantClient = { upsert: jest.fn(() => Promise.resolve({})), delete: jest.fn(() => Promise.resolve({})) };
    Object.assign(store, { qdrantClient });
    const chunk = { content: "c", heading: null, page: 2, indexedText: "T\n\nc", vector: [1, 0] };
    await store.upsertDocument(ctx, { id: "kb1", dimensions: 2 }, document, [chunk]);
    expect(qdrantClient.upsert).toHaveBeenCalledWith("kb_2", {
      wait: true,
      points: [
        {
          id: pointIdOf("d1", 0),
          vector: {
            dense: [1, 0],
            bm25: { text: "T\n\nc", model: "qdrant/bm25", options: BM25_OPTIONS },
          },
          payload: {
            knowledgeBaseId: "kb1",
            documentId: "d1",
            sourceId: "s1",
            position: 0,
            content: "c",
            title: "Guide",
            url: null,
            heading: null,
            page: 2,
          },
        },
      ],
    });
    expect(qdrantClient.delete).toHaveBeenCalledWith("kb_2", {
      wait: true,
      filter: {
        must: [
          { key: "knowledgeBaseId", match: { value: "kb1" } },
          { key: "documentId", match: { value: "d1" } },
          { key: "position", range: { gte: 1 } },
        ],
      },
    });
  });

  it("gives a chunk the same UUID on every reindex, and different chunks different ones", () => {
    expect(pointIdOf("d1", 0)).toBe(pointIdOf("d1", 0));
    expect(pointIdOf("d1", 0)).not.toBe(pointIdOf("d1", 1));
    expect(pointIdOf("d1", 0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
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
