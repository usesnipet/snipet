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
  };
  const manager = {
    getRepository: () => repo,
    dataSource: { getMetadata: () => ({ name: "X" }) },
  } as unknown as EntityManager;
  const vectorStore = {
    deleteKnowledgeBase: jest.fn(() => Promise.resolve()),
    deleteSource: jest.fn(() => Promise.resolve()),
  };
  const store = vectorStore as unknown as KnowledgeVectorStore;
  return {
    repo,
    vectorStore,
    knowledgeBaseService: new KnowledgeBaseService(manager, store),
    knowledgeSourceService: new KnowledgeSourceService(manager, store),
  };
}

/** A store whose Qdrant client records deletes; `exists` says whether the collection is there. */
function storeWithClient(exists = true) {
  const store = new KnowledgeVectorStore();
  const qdrantClient = {
    collectionExists: jest.fn(() => Promise.resolve({ exists })),
    delete: jest.fn(() => Promise.resolve({})),
  };
  Object.assign(store, { qdrantClient });
  return { store, qdrantClient };
}

describe("knowledge services", () => {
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

  it("does nothing for a base never embedded or a missing collection", async () => {
    const neverEmbedded = storeWithClient();
    await neverEmbedded.store.deleteKnowledgeBase(ctx, { id: "kb1", dimensions: null });
    expect(neverEmbedded.qdrantClient.collectionExists).not.toHaveBeenCalled();
    const missing = storeWithClient(false);
    await missing.store.deleteKnowledgeBase(ctx, knowledgeBase);
    expect(missing.qdrantClient.delete).not.toHaveBeenCalled();
  });

  it("refuses a request without a base id", async () => {
    const { store, qdrantClient } = storeWithClient();
    await expect(store.deleteKnowledgeBase(ctx, { id: "", dimensions: 3072 })).rejects.toThrow("knowledge base id");
    expect(qdrantClient.delete).not.toHaveBeenCalled();
  });
});
