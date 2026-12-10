import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { S3SourceDriver } from "#src/drivers/knowledge-source/providers/s3/s3.source.js";
import { S3HealthCheckDriver } from "#src/drivers/shared/s3/s3.health.js";
import { jest } from "@jest/globals";
import { ConflictException, Logger } from "@nestjs/common";
import { SECRET_PLACEHOLDER } from "@snipet/server-common";
import { KnowledgeDocumentStatus, KnowledgeSourceStatus } from "@snipet/shared";
import { knowledgeSourceManifestSchema } from "@snipet/shared/core";
import { Not } from "typeorm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { KnowledgeBaseService } from "../base/knowledge-base.service.js";
import { KnowledgeDocumentService } from "../document/knowledge-document.service.js";
import { KnowledgeVectorStore } from "../vector/knowledge-vector.store.js";

import { KnowledgeSourceService } from "./knowledge-source.service.js";

import type { EntityManager } from "typeorm";
import type { KnowledgeSourceEntity } from "./knowledge-source.entity.js";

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
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(manager),
  } as unknown as EntityManager;
  const vectorStore = {
    ensureCollection: jest.fn(() => Promise.resolve()),
    deleteKnowledgeBase: jest.fn(() => Promise.resolve()),
    deleteSource: jest.fn(() => Promise.resolve()),
  };
  const store = vectorStore as unknown as KnowledgeVectorStore;
  // A model whose vectors have 3 dimensions, or `dimensions` when asked for them.
  const llmConnectionService = {
    embed: jest.fn(
      (_ctx: AppContext, _target: object, _inputs: string[], { dimensions }: { dimensions?: number } = {}) =>
        Promise.resolve({ vectors: [Array<number>(dimensions ?? 3).fill(0)] }),
    ),
  };
  const storage = { deleteDir: jest.fn(() => Promise.resolve()) };
  return {
    repo,
    vectorStore,
    llmConnectionService,
    storage,
    knowledgeBaseService: new KnowledgeBaseService(
      manager,
      store,
      llmConnectionService as never,
      storage as never,
      new QuotaService({} as never, new QuotaPolicy()),
    ),
    knowledgeSourceService: new KnowledgeSourceService(
      manager,
      manifestRegistry,
      driverRegistry,
      store,
      storage as never,
      new QuotaService({} as never, new QuotaPolicy()),
    ),
  };
}

const driverRegistry = new KnowledgeSourceDriverRegistry({
  source: [new S3SourceDriver()],
  healthCheck: [new S3HealthCheckDriver()],
});
const s3Manifest: unknown = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../drivers/knowledge-source/manifests/s3.json"), "utf8"),
);
const manifestRegistry = new KnowledgeSourceManifestRegistry(
  "knowledge source",
  () => [{ source: "s3.json", raw: s3Manifest }],
  knowledgeSourceManifestSchema,
  driverRegistry,
  new Logger("test"),
);
const s3Config = { bucket: "docs", region: "us-east-1", accessKeyId: "AKIA", secretAccessKey: "s3cr3t" };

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

beforeAll(() => manifestRegistry.init());

describe("knowledge services", () => {
  it("creating a base probes the model's size and ensures its collection", async () => {
    const { knowledgeBaseService, repo, vectorStore, llmConnectionService } = setup();
    await knowledgeBaseService.create(ctx, createDto);
    expect(llmConnectionService.embed).toHaveBeenCalledWith(
      ctx,
      { connectionId: "c1", model: "bge-m3" },
      ["dimension probe"],
      { dimensions: undefined, purpose: "document" },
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

  it("masks only the manifest's secret fields and restores placeholders on update", async () => {
    const stored = { id: "s1", knowledgeBaseId: "kb1", driver: "s3", config: s3Config };
    const { knowledgeSourceService, repo } = setup(stored);
    expect(knowledgeSourceService.mask(ctx, stored as unknown as KnowledgeSourceEntity).config).toEqual({
      ...s3Config,
      secretAccessKey: SECRET_PLACEHOLDER,
    });
    await knowledgeSourceService.updateById(ctx, "s1", {
      config: { ...s3Config, bucket: "other", secretAccessKey: SECRET_PLACEHOLDER },
    });
    expect(repo.update).toHaveBeenCalledWith("s1", {
      config: expect.objectContaining({
        bucket: "other",
        secretAccessKey: "s3cr3t",
        prefix: "",
        timeout: 10,
      }) as unknown,
    });
  });

  it("a config the manifest refuses is not saved", async () => {
    const { knowledgeSourceService, repo } = setup();
    await expect(
      knowledgeSourceService.create(ctx, {
        knowledgeBaseId: "kb1",
        name: "docs",
        driver: "s3",
        config: { bucket: "docs" },
      }),
    ).rejects.toThrow("validation failed");
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("a config change puts the source pending, unless it is syncing", async () => {
    const { knowledgeSourceService, repo } = setup({
      id: "s1",
      knowledgeBaseId: "kb1",
      driver: "s3",
      config: s3Config,
    });
    await knowledgeSourceService.updateById(ctx, "s1", { config: s3Config });
    expect(repo.update).toHaveBeenNthCalledWith(
      1,
      { id: "s1", status: Not(KnowledgeSourceStatus.SYNCING) },
      { status: KnowledgeSourceStatus.PENDING },
    );
  });

  it("a source that is syncing refuses a resync, and keeps its config", async () => {
    const { knowledgeSourceService, repo } = setup({
      id: "s1",
      knowledgeBaseId: "kb1",
      driver: "s3",
      config: s3Config,
    });
    repo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(knowledgeSourceService.requestSync(ctx, "s1")).rejects.toThrow(ConflictException);
    repo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(knowledgeSourceService.updateById(ctx, "s1", { config: s3Config })).rejects.toThrow(ConflictException);
    expect(repo.update).toHaveBeenCalledTimes(2);
  });

  it("renaming a source doesn't ask for a sync", async () => {
    const { knowledgeSourceService, repo } = setup({
      id: "s1",
      knowledgeBaseId: "kb1",
      driver: "s3",
      config: s3Config,
    });
    await knowledgeSourceService.updateById(ctx, "s1", { name: "renamed" });
    expect(repo.update).toHaveBeenCalledWith("s1", { name: "renamed" });
  });

  it("deleting a source removes its uploaded files", async () => {
    const { knowledgeSourceService, storage } = setup({ id: "s1", knowledgeBaseId: "kb1", knowledgeBase });
    await knowledgeSourceService.deleteById(ctx, "s1");
    expect(storage.deleteDir).toHaveBeenCalledWith("knowledge", "kb1/s1");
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

describe("KnowledgeDocumentService.retryFailed", () => {
  it("queues only the base's failed documents again, with their tries reset", async () => {
    const { repo } = setup();
    const service = new KnowledgeDocumentService(
      { getRepository: () => repo, dataSource: { getMetadata: () => ({ name: "X" }) } } as unknown as EntityManager,
      {} as never,
      new QuotaService({} as never, new QuotaPolicy()),
    );
    expect(await service.retryFailed(ctx, "kb1")).toBe(1);
    await service.retryFailed(ctx, "kb1", "d1");
    const reset = { status: KnowledgeDocumentStatus.PENDING, attempts: 0, error: null };
    expect(repo.update.mock.calls).toEqual([
      [{ knowledgeBaseId: "kb1", status: KnowledgeDocumentStatus.FAILED }, reset],
      [{ knowledgeBaseId: "kb1", status: KnowledgeDocumentStatus.FAILED, id: "d1" }, reset],
    ]);
  });
});
