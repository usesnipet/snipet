import { AppContext } from "#src/common/context/app-context.js";
import { jest } from "@jest/globals";
import { SECRET_PLACEHOLDER } from "@snipet/server-common";

import { KnowledgeBaseService } from "./knowledge-base.service.js";
import { KnowledgeSourceService } from "./knowledge-source.service.js";
import { KnowledgeVectorStore } from "./knowledge-vector.store.js";

import type { EntityManager } from "typeorm";
import type { KnowledgeSource } from "../entities/knowledge-source.entity.js";

const ctx = AppContext.create("test");

const knowledgeBase = { id: "kb1", dimensions: 3072 };

function setup(row: object | null = knowledgeBase) {
  const repo = {
    delete: jest.fn(() => Promise.resolve({ affected: 1 })),
    update: jest.fn(() => Promise.resolve({ affected: 1 })),
    findOneBy: jest.fn(() => Promise.resolve(row)),
    findOne: jest.fn(() => Promise.resolve(row)),
    create: jest.fn((dto: object) => dto),
    save: jest.fn((entity: object) => Promise.resolve({ id: "kb1", ...entity })),
  };
  const manager = {
    getRepository: () => repo,
    dataSource: { getMetadata: () => ({ name: "X" }) },
  } as unknown as EntityManager;
  const vectorStore = {
    ensureCollection: jest.fn(() => Promise.resolve()),
    deleteKnowledgeBase: jest.fn(() => Promise.resolve()),
    deleteSource: jest.fn(() => Promise.resolve()),
  };
  const store = vectorStore as unknown as KnowledgeVectorStore;
  // A model whose vectors have 3 dimensions, or `dimensions` when asked for them.
  const llmConnectionService = {
    embed: jest.fn((_ctx: AppContext, _target: object, _inputs: string[], dimensions?: number) =>
      Promise.resolve({ vectors: [Array<number>(dimensions ?? 3).fill(0)] }),
    ),
  };
  return {
    repo,
    vectorStore,
    llmConnectionService,
    knowledgeBaseService: new KnowledgeBaseService(manager, store, llmConnectionService as never),
    knowledgeSourceService: new KnowledgeSourceService(manager, store),
  };
}

/** A store whose Qdrant client records calls; `exists` says whether the collection is there. */
function storeWithClient(exists = true) {
  const store = new KnowledgeVectorStore();
  const qdrantClient = {
    collectionExists: jest.fn(() => Promise.resolve({ exists })),
    delete: jest.fn(() => Promise.resolve({})),
    createCollection: jest.fn(() => Promise.resolve(true)),
    createPayloadIndex: jest.fn(() => Promise.resolve({})),
  };
  Object.assign(store, { qdrantClient });
  return { store, qdrantClient };
}

const createDto = { name: "docs", llmConnectionId: "c1", embeddingModel: "bge-m3" };

describe("knowledge services", () => {
  it("creating a base probes the model's size and ensures its collection", async () => {
    const { knowledgeBaseService, repo, vectorStore, llmConnectionService } = setup();
    await knowledgeBaseService.create(ctx, createDto);
    expect(llmConnectionService.embed).toHaveBeenCalledWith(
      ctx,
      { connectionId: "c1", model: "bge-m3" },
      ["dimension probe"],
      undefined,
    );
    expect(vectorStore.ensureCollection).toHaveBeenCalledWith(ctx, 3);
    expect(repo.save).toHaveBeenCalledWith({ ...createDto, embeddingDimensions: null, dimensions: 3 });
  });

  it("a smaller size is asked of the model and stored", async () => {
    const { knowledgeBaseService, repo } = setup();
    await knowledgeBaseService.create(ctx, { ...createDto, embeddingDimensions: 2 });
    expect(repo.save).toHaveBeenCalledWith({ ...createDto, embeddingDimensions: 2, dimensions: 2 });
  });

  it("a model that ignores the asked size is refused before anything is created", async () => {
    const { knowledgeBaseService, repo, vectorStore, llmConnectionService } = setup();
    llmConnectionService.embed.mockResolvedValueOnce({ vectors: [[0, 0, 0]] });
    await expect(knowledgeBaseService.create(ctx, { ...createDto, embeddingDimensions: 2 })).rejects.toThrow(
      "returned 3 dimensions instead of 2",
    );
    expect(vectorStore.ensureCollection).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("deleting a base removes its points", async () => {
    const { knowledgeBaseService, repo, vectorStore } = setup();
    await knowledgeBaseService.deleteById(ctx, "kb1");
    expect(repo.delete).toHaveBeenCalledWith("kb1");
    expect(vectorStore.deleteKnowledgeBase).toHaveBeenCalledWith(ctx, knowledgeBase);
  });

  it("the base stays deleted when Qdrant fails", async () => {
    const { knowledgeBaseService, vectorStore } = setup();
    vectorStore.deleteKnowledgeBase.mockRejectedValueOnce(new Error("qdrant down"));
    await expect(knowledgeBaseService.deleteById(ctx, "kb1")).resolves.toBeUndefined();
  });

  it("Qdrant is not touched when the base is not found", async () => {
    const { knowledgeBaseService, vectorStore } = setup(null);
    await expect(knowledgeBaseService.deleteById(ctx, "kb1")).rejects.toThrow("not found");
    expect(vectorStore.deleteKnowledgeBase).not.toHaveBeenCalled();
  });

  it("deleting a source removes only its points", async () => {
    const { knowledgeSourceService, vectorStore } = setup({ id: "s1", knowledgeBaseId: "kb1", knowledgeBase });
    await knowledgeSourceService.deleteById(ctx, "s1");
    expect(vectorStore.deleteSource).toHaveBeenCalledWith(ctx, knowledgeBase, "s1");
  });

  it("masks every config value and restores placeholders on update", async () => {
    const stored = { id: "s1", knowledgeBaseId: "kb1", config: { bucket: "docs", secretKey: "s3cr3t" } };
    const { knowledgeSourceService, repo } = setup(stored);
    expect(knowledgeSourceService.mask(ctx, stored as unknown as KnowledgeSource).config).toEqual({
      bucket: SECRET_PLACEHOLDER,
      secretKey: SECRET_PLACEHOLDER,
    });
    await knowledgeSourceService.updateById(ctx, "s1", { config: { bucket: "other", secretKey: SECRET_PLACEHOLDER } });
    expect(repo.update).toHaveBeenCalledWith("s1", { config: { bucket: "other", secretKey: "s3cr3t" } });
  });
});

describe("KnowledgeVectorStore", () => {
  it("deletes from the collection of the base's size, filtered by the base", async () => {
    const { store, qdrantClient } = storeWithClient();
    await store.deleteSource(ctx, knowledgeBase, "s1");
    expect(qdrantClient.delete).toHaveBeenCalledWith("kb_3072", {
      wait: true,
      filter: {
        must: [
          { key: "knowledgeBaseId", match: { value: "kb1" } },
          { key: "sourceId", match: { value: "s1" } },
        ],
      },
    });
  });

  it("does nothing when the collection is missing", async () => {
    const missing = storeWithClient(false);
    await missing.store.deleteKnowledgeBase(ctx, knowledgeBase);
    expect(missing.qdrantClient.delete).not.toHaveBeenCalled();
  });

  it("creates a missing collection with the tenant index, and leaves an existing one alone", async () => {
    const missing = storeWithClient(false);
    await missing.store.ensureCollection(ctx, 1024);
    expect(missing.qdrantClient.createCollection).toHaveBeenCalledWith("kb_1024", {
      vectors: { dense: { size: 1024, distance: "Cosine" } },
      sparse_vectors: { bm25: { modifier: "idf" } },
      hnsw_config: { m: 0, payload_m: 16 },
    });
    expect(missing.qdrantClient.createPayloadIndex).toHaveBeenCalledWith("kb_1024", {
      field_name: "knowledgeBaseId",
      field_schema: { type: "keyword", is_tenant: true },
      wait: true,
    });
    const existing = storeWithClient(true);
    await existing.store.ensureCollection(ctx, 1024);
    expect(existing.qdrantClient.createCollection).not.toHaveBeenCalled();
  });

  it("a collection created concurrently by another base counts as created", async () => {
    const { store, qdrantClient } = storeWithClient(false);
    qdrantClient.createCollection.mockRejectedValueOnce(new Error("already exists"));
    qdrantClient.collectionExists.mockResolvedValueOnce({ exists: false }).mockResolvedValueOnce({ exists: true });
    await expect(store.ensureCollection(ctx, 1024)).resolves.toBeUndefined();
    expect(qdrantClient.createPayloadIndex).not.toHaveBeenCalled();
  });

  it("refuses a request without a base id", async () => {
    const { store, qdrantClient } = storeWithClient();
    await expect(store.deleteKnowledgeBase(ctx, { id: "", dimensions: 3072 })).rejects.toThrow("knowledge base id");
    expect(qdrantClient.delete).not.toHaveBeenCalled();
  });
});
