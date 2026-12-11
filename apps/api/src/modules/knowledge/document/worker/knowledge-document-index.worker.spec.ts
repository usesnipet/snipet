import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { jest } from "@jest/globals";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { KnowledgeBaseEntity } from "../../base/knowledge-base.entity.js";
import { KnowledgeSourceEntity } from "../../source/knowledge-source.entity.js";
import { BM25_OPTIONS, KnowledgeVectorStore, pointIdOf } from "../../vector/knowledge-vector.store.js";
import { KnowledgeDocumentEntity } from "../knowledge-document.entity.js";

import {
  indexedTextOf,
  KnowledgeDocumentIndexWorker,
  MAX_ATTEMPTS,
  PROGRESS_BATCH,
} from "./knowledge-document-index.worker.js";

import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");

/** The document as the worker updates it: only while it is still processing. */
const processing = { id: "d1", status: KnowledgeDocumentStatus.PROCESSING };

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
  knowledgeBaseId: "kb1",
  sourceId: "s1",
  externalId: "guide.md",
  title: "Guide",
  url: null,
  mimeType: null,
  attempts: 0,
} as unknown as KnowledgeDocumentEntity;

function setup(
  file: { body: Buffer; mimeType: string | null } = { body: Buffer.from("# Setup\nrun it"), mimeType: null },
) {
  const documentRepo = {
    update: jest.fn((_where: unknown, _values: unknown) => Promise.resolve({ affected: 1 })),
    create: jest.fn((row: object) => row),
  };
  const byEntity = new Map<unknown, object>([
    [KnowledgeDocumentEntity, documentRepo],
    [KnowledgeBaseEntity, { findOneByOrFail: () => Promise.resolve(knowledgeBase) }],
    [KnowledgeSourceEntity, { findOneByOrFail: () => Promise.resolve(source) }],
  ]);
  const claimed: object[] = [];
  const manager = {
    getRepository: (entity: unknown) => byEntity.get(entity),
    query: jest.fn(() => Promise.resolve([claimed.splice(0), 0])),
  } as unknown as EntityManager;
  const vectorStore = { upsertDocument: jest.fn(() => Promise.resolve()) };
  const llmConnectionService = {
    embed: jest.fn((_ctx: unknown, _target: unknown, inputs: string[]) =>
      Promise.resolve({ vectors: inputs.map(() => [0.1, 0.2]) }),
    ),
  };
  const fetch = jest.fn(() => Promise.resolve(file));
  const registry = { get: () => ({ validateOptions: (o: unknown) => o, fetch }) };
  const service = new KnowledgeDocumentIndexWorker(
    manager,
    vectorStore as unknown as KnowledgeVectorStore,
    llmConnectionService as never,
    registry as never,
    new QuotaService({} as never, new QuotaPolicy()),
  );
  return { service, documentRepo, vectorStore, llmConnectionService, fetch, claimed };
}

describe("KnowledgeDocumentIndexWorker.index", () => {
  it("fetches, parses, embeds with title and heading, stores the points and marks the document indexed", async () => {
    const { service, documentRepo, vectorStore, llmConnectionService } = setup();
    await service.index(ctx, document);
    const indexedText = indexedTextOf("Guide", "Setup", "run it");
    expect(indexedText).toBe("Guide > Setup\n\nrun it");
    expect(llmConnectionService.embed).toHaveBeenCalledWith(ctx, { connectionId: "c1", model: "m" }, [indexedText], {
      dimensions: undefined,
      purpose: "document",
    });
    expect(vectorStore.upsertDocument).toHaveBeenCalledWith(ctx, knowledgeBase, document, [
      { content: "run it", heading: "Setup", page: null, indexedText, vector: [0.1, 0.2] },
    ]);
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED, attempts: 0, error: null }),
    );
  });

  it("records the chunks and the embedding's progress, a batch at a time", async () => {
    // 150 sections too big to share a chunk: 150 chunks, embedded PROGRESS_BATCH at a time.
    const markdown = Array.from({ length: 150 }, (_, i) => `# Part ${i}\n\n${"word ".repeat(500)}`).join("\n\n");
    const { service, documentRepo, llmConnectionService } = setup({
      body: Buffer.from(markdown),
      mimeType: "text/markdown",
    });
    await service.index(ctx, document);
    const progress = documentRepo.update.mock.calls.map(([, values]) => values as Record<string, unknown>);
    const total = progress[0].chunksTotal as number;
    const batches = Math.ceil(total / PROGRESS_BATCH);
    expect(batches).toBeGreaterThan(1);
    expect(progress[0]).toEqual({ chunksTotal: total, chunksEmbedded: 0 });
    expect(llmConnectionService.embed).toHaveBeenCalledTimes(batches);
    expect(progress.slice(1, -1)).toEqual(
      Array.from({ length: batches }, (_, i) => ({ chunksEmbedded: Math.min((i + 1) * PROGRESS_BATCH, total) })),
    );
    expect(progress.at(-1)).toEqual(expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED }));
  });

  it("an unreadable file fails at once, without retries", async () => {
    const { service, documentRepo, vectorStore } = setup({ body: Buffer.from("x"), mimeType: "image/png" });
    await service.index(ctx, { ...document, externalId: "photo.png" });
    expect(vectorStore.upsertDocument).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a file listed larger than the limit fails at once, without being fetched", async () => {
    const { service, documentRepo, fetch } = setup();
    await service.index(ctx, { ...document, size: (env.KNOWLEDGE_MAX_FILE_MB + 1) * 1024 * 1024 });
    expect(fetch).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a fetched file larger than the limit fails at once when the source listed no size", async () => {
    const { service, documentRepo, vectorStore } = setup({
      body: Buffer.alloc((env.KNOWLEDGE_MAX_FILE_MB + 1) * 1024 * 1024),
      mimeType: "text/markdown",
    });
    await service.index(ctx, { ...document, size: null });
    expect(vectorStore.upsertDocument).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED, attempts: 1 }),
    );
  });

  it("a transient failure goes back to pending until the last attempt", async () => {
    const { service, documentRepo, fetch } = setup();
    fetch.mockRejectedValue(new Error("source down"));
    await service.index(ctx, document);
    expect(documentRepo.update).toHaveBeenLastCalledWith(processing, {
      status: KnowledgeDocumentStatus.PENDING,
      attempts: 1,
      error: "source down",
    });
    await service.index(ctx, { ...document, attempts: MAX_ATTEMPTS - 1 });
    expect(documentRepo.update).toHaveBeenLastCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.FAILED }),
    );
  });

  it("refuses vectors of the wrong size", async () => {
    const { service, documentRepo, vectorStore, llmConnectionService } = setup();
    llmConnectionService.embed.mockResolvedValueOnce({ vectors: [[1, 2, 3]] });
    await service.index(ctx, document);
    expect(vectorStore.upsertDocument).not.toHaveBeenCalled();
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ error: "the model returned 3 dimensions, the base has 2" }),
    );
  });
});

describe("KnowledgeDocumentIndexWorker.indexNext", () => {
  it("indexes the document it claimed and says when there was none", async () => {
    const { service, documentRepo, vectorStore, claimed } = setup();
    claimed.push(document);
    await expect(service.indexNext(ctx)).resolves.toBe(true);
    expect(vectorStore.upsertDocument).toHaveBeenCalledTimes(1);
    expect(documentRepo.update).toHaveBeenCalledWith(processing, expect.objectContaining({ status: "indexed" }));
    await expect(service.indexNext(ctx)).resolves.toBe(false);
    expect(vectorStore.upsertDocument).toHaveBeenCalledTimes(1);
  });

  it("claims a document with its bigint size as a number", async () => {
    const { service, claimed } = setup();
    claimed.push({ ...document, size: "2048" }, { ...document, size: null });
    await expect(service.claim(ctx)).resolves.toEqual(expect.objectContaining({ size: 2048 }));
  });

  it("documents left processing by a dead worker go back to pending on boot", async () => {
    const { service, documentRepo } = setup();
    await service.resetInterrupted(ctx);
    expect(documentRepo.update).toHaveBeenCalledWith(
      { status: KnowledgeDocumentStatus.PROCESSING },
      { status: KnowledgeDocumentStatus.PENDING },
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

describe("KnowledgeDocumentIndexWorker.removeOrphans", () => {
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
    const service = new KnowledgeDocumentIndexWorker(
      manager,
      vectorStore as never,
      {} as never,
      {} as never,
      new QuotaService({} as never, new QuotaPolicy()),
    );
    await expect(service.removeOrphans(ctx)).resolves.toBe(2);
    expect(vectorStore.deleteKnowledgeBase).toHaveBeenCalledWith(ctx, { id: "kb-gone", dimensions: 2 });
    expect(vectorStore.deleteSource).toHaveBeenCalledWith(ctx, { id: "kb1", dimensions: 2 }, "s-gone");
  });
});
