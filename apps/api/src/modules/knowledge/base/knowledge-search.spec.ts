import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { jest } from "@jest/globals";
import { QdrantClient } from "@qdrant/js-client-rest";
import { randomUUID } from "node:crypto";

import { KnowledgeVectorStore, pointIdOf } from "../vector/knowledge-vector.store.js";

import { fuseByRank, KnowledgeSearchService } from "./knowledge-search.service.js";

import type { KnowledgeSearchHit } from "@snipet/shared";
import type { EntityManager } from "typeorm";

const ctx = AppContext.create("test");

/** An unusual size, so the test owns its collection and drops it at the end. */
const DIMENSIONS = 5;

const qdrant = new QdrantClient({ url: env.QDRANT_URL, apiKey: env.QDRANT_API_KEY });
const store = new KnowledgeVectorStore();
const collection = store.collectionOf(DIMENSIONS);

/** Unit vector along axis `i`: documents on different axes share nothing for the dense search. */
function axis(i: number): number[] {
  return Array.from({ length: DIMENSIONS }, (_, j) => (j === i ? 1 : 0.01));
}

const kbA = {
  id: randomUUID(),
  dimensions: DIMENSIONS,
  llmConnectionId: "c",
  embeddingModel: "model-a",
  embeddingDimensions: null,
};
const kbB = {
  id: randomUUID(),
  dimensions: DIMENSIONS,
  llmConnectionId: "c",
  embeddingModel: "model-b",
  embeddingDimensions: null,
};

/** Stores a one-chunk document in `knowledgeBase`; returns its id. */
async function seed(knowledgeBase: typeof kbA, text: string, vector: number[]): Promise<string> {
  const id = randomUUID();
  const document = { id, sourceId: randomUUID(), title: text, url: null };
  await store.upsertPoints(ctx, knowledgeBase, document, [
    { id: pointIdOf(id, text, 0), position: 0, content: text, heading: null, page: null, indexedText: text, vector },
  ]);
  return id;
}

/** A search service over `kbA` and `kbB`, whose models embed every query to the vector `vectorOf` gives. */
function service(vectorOf: Record<string, number[]>) {
  const manager = {
    getRepository: () => ({
      findBy: ({ id }: { id: { value: string[] } }) =>
        Promise.resolve([kbA, kbB].filter((kb) => id.value.includes(kb.id))),
    }),
  } as unknown as EntityManager;
  const embed = jest.fn((_ctx: AppContext, target: { model: string }) =>
    Promise.resolve({ vectors: [vectorOf[target.model]] }),
  );
  return { embed, searchService: new KnowledgeSearchService(manager, store, { embed } as never) };
}

const ids: Record<string, string> = {};

/** Skipped without a Qdrant to talk to, like in CI with no compose. */
const reachable = await qdrant.getCollections().then(
  () => true,
  () => false,
);
const describeQdrant = reachable ? describe : describe.skip;

describeQdrant("knowledge search (Qdrant)", () => {
  beforeAll(async () => {
    if ((await qdrant.collectionExists(collection)).exists) throw new Error(`${collection} already exists`);
    await store.ensureCollection(ctx, DIMENSIONS);
    ids.invoice = await seed(kbA, "How to cancel an invoice in the billing screen", axis(0));
    ids.vacation = await seed(kbA, "Vacation policy: employees get thirty days off", axis(1));
    ids.error = await seed(kbA, "Error code XJ4471 means the certificate expired", axis(2));
    ids.otherBase = await seed(kbB, "Error code XJ4471 in the other base", axis(0));
  }, 30_000);

  afterAll(async () => {
    await qdrant.deleteCollection(collection);
  });

  it("finds a rare exact term through BM25 even when the dense vector points elsewhere", async () => {
    const { searchService } = service({ "model-a": axis(0), "model-b": axis(0) });
    const hits = await searchService.search(ctx, [kbA.id], { query: "XJ4471", limit: 3 });
    expect(hits[0].documentId).toBe(ids.error);
  });

  it("finds a paraphrase through the dense vector", async () => {
    const { searchService } = service({ "model-a": axis(1), "model-b": axis(1) });
    const hits = await searchService.search(ctx, [kbA.id], { query: "number of holidays allowed", limit: 3 });
    expect(hits[0].documentId).toBe(ids.vacation);
  });

  it("never returns another base's points from the shared collection", async () => {
    const { searchService } = service({ "model-a": axis(0), "model-b": axis(0) });
    const hits = await searchService.search(ctx, [kbB.id], { query: "invoice XJ4471", limit: 10 });
    expect(hits.map((hit) => hit.documentId)).toEqual([ids.otherBase]);
  });

  it("embeds once per model and searches each base with its own vector", async () => {
    const { embed, searchService } = service({ "model-a": axis(2), "model-b": axis(0) });
    const hits = await searchService.search(ctx, [kbA.id, kbB.id], { query: "certificate", limit: 10 });
    expect(embed).toHaveBeenCalledTimes(2);
    for (const hit of hits) expect([kbA.id, kbB.id]).toContain(hit.knowledgeBaseId);
    expect(hits.filter((hit) => hit.knowledgeBaseId === kbB.id).map((hit) => hit.documentId)).toEqual([ids.otherBase]);
    expect(hits.filter((hit) => hit.knowledgeBaseId === kbA.id)[0].documentId).toBe(ids.error);
  });
});

describe("fuseByRank", () => {
  const hit = (documentId: string, score: number) => ({ documentId, score }) as KnowledgeSearchHit;

  it("interleaves the bases by rank, whatever their raw scores", () => {
    const fused = fuseByRank(
      [
        [hit("a1", 0.9), hit("a2", 0.8)],
        [hit("b1", 0.1), hit("b2", 0.05)],
      ],
      3,
    );
    expect(fused.map((h) => h.documentId)).toEqual(["a1", "b1", "a2"]);
  });

  it("keeps a single base's list and scores", () => {
    expect(fuseByRank([[hit("a1", 0.9), hit("a2", 0.8)]], 1)).toEqual([hit("a1", 0.9)]);
  });
});
