import { AppContext } from "#src/common/context/app-context.js";
import { jest } from "@jest/globals";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { KnowledgeBase } from "../entities/knowledge-base.entity.js";
import { KnowledgeDocument } from "../entities/knowledge-document.entity.js";
import { KnowledgeSource } from "../entities/knowledge-source.entity.js";
import { indexedTextOf, KnowledgeIngestionService, MAX_ATTEMPTS } from "./knowledge-ingestion.service.js";
import { KnowledgeIngestionWorker } from "../worker/knowledge-ingestion.worker.js";
import { BM25_OPTIONS, KnowledgeVectorStore, pointIdOf } from "./knowledge-vector.store.js";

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
} as unknown as KnowledgeDocument;

function setup(
  file: { body: Buffer; mimeType: string | null } = { body: Buffer.from("# Setup\nrun it"), mimeType: null },
) {
  const documentRepo = { update: jest.fn(() => Promise.resolve({ affected: 1 })) };
  const byEntity = new Map<unknown, object>([
    [KnowledgeDocument, documentRepo],
    [KnowledgeBase, { findOneByOrFail: () => Promise.resolve(knowledgeBase) }],
    [KnowledgeSource, { findOneByOrFail: () => Promise.resolve(source) }],
  ]);
  const manager = { getRepository: (entity: unknown) => byEntity.get(entity) } as unknown as EntityManager;
  const vectorStore = { upsertDocument: jest.fn(() => Promise.resolve()) };
  const llmConnectionService = {
    embed: jest.fn((_ctx: unknown, _target: unknown, inputs: string[]) =>
      Promise.resolve({ vectors: inputs.map(() => [0.1, 0.2]) }),
    ),
  };
  const fetch = jest.fn(() => Promise.resolve(file));
  const registry = { get: () => ({ validateOptions: (o: unknown) => o, fetch }) };
  const service = new KnowledgeIngestionService(
    manager,
    vectorStore as unknown as KnowledgeVectorStore,
    llmConnectionService as never,
    registry as never,
  );
  return { service, documentRepo, vectorStore, llmConnectionService, fetch };
}

describe("KnowledgeIngestionService.index", () => {
  it("fetches, parses, embeds with title and heading, stores the points and marks the document indexed", async () => {
    const { service, documentRepo, vectorStore, llmConnectionService } = setup();
    await service.index(ctx, document);
    const indexedText = indexedTextOf("Guide", "Setup", "run it");
    expect(indexedText).toBe("Guide > Setup\n\nrun it");
    expect(llmConnectionService.embed).toHaveBeenCalledWith(
      ctx,
      { connectionId: "c1", model: "m" },
      [indexedText],
      undefined,
    );
    expect(vectorStore.upsertDocument).toHaveBeenCalledWith(ctx, knowledgeBase, document, [
      { content: "run it", heading: "Setup", page: null, indexedText, vector: [0.1, 0.2] },
    ]);
    expect(documentRepo.update).toHaveBeenCalledWith(
      processing,
      expect.objectContaining({ status: KnowledgeDocumentStatus.INDEXED, attempts: 0, error: null }),
    );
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

describe("KnowledgeIngestionWorker.tick", () => {
  function workerWith(claimed: number, purged = 0) {
    const service = {
      recoverStuck: jest.fn(() => Promise.resolve(0)),
      purgeDeleted: jest.fn(() => Promise.resolve(purged)),
      claim: jest.fn(() => Promise.resolve(Array.from({ length: claimed }, (_, i) => ({ id: `d${i}` })))),
      index: jest.fn(() => Promise.resolve()),
    };
    return { worker: new KnowledgeIngestionWorker(service as never, {} as never), service };
  }

  it("indexes what it claimed and reports a full round as having more", async () => {
    const full = workerWith(2);
    await expect(full.worker.tick(ctx)).resolves.toBe(true);
    expect(full.service.index).toHaveBeenCalledTimes(2);
    const partial = workerWith(1);
    await expect(partial.worker.tick(ctx)).resolves.toBe(false);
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

describe("KnowledgeIngestionService.cleanOrphans", () => {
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
      [KnowledgeBase, { find: () => Promise.resolve([{ id: "kb1", dimensions: 2 }]) }],
      [KnowledgeSource, { find: () => Promise.resolve([{ id: "s1" }]) }],
    ]);
    const manager = { getRepository: (entity: unknown) => byEntity.get(entity) } as unknown as EntityManager;
    const service = new KnowledgeIngestionService(manager, vectorStore as never, {} as never, {} as never);
    await expect(service.cleanOrphans(ctx)).resolves.toBe(2);
    expect(vectorStore.deleteKnowledgeBase).toHaveBeenCalledWith(ctx, { id: "kb-gone", dimensions: 2 });
    expect(vectorStore.deleteSource).toHaveBeenCalledWith(ctx, { id: "kb1", dimensions: 2 }, "s-gone");
  });
});
