import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { QdrantClient } from "@qdrant/js-client-rest";
import { randomUUID } from "node:crypto";

import { KnowledgeVectorStore, pointIdOf, pointIdsOf } from "./knowledge-vector.store.js";

import type { EmbeddedChunk } from "./knowledge-vector.store.js";

const ctx = AppContext.create("test");

describe("pointIdsOf", () => {
  it("keeps a chunk's id when text is inserted above it", () => {
    const before = pointIdsOf("d1", ["intro", "body"]);
    const after = pointIdsOf("d1", ["new", "intro", "body"]);
    expect(after.slice(1)).toEqual(before);
  });

  it("gives repeated text a point per occurrence, and other documents other ids", () => {
    const [first, , second] = pointIdsOf("d1", ["footer", "body", "footer"]);
    expect(first).toBe(pointIdOf("d1", "footer", 0));
    expect(second).toBe(pointIdOf("d1", "footer", 1));
    expect(first).not.toBe(second);
    expect(pointIdOf("d2", "footer", 0)).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

/** An unusual size, so the test owns its collection and drops it at the end. */
const DIMENSIONS = 7;

const qdrant = new QdrantClient({ url: env.QDRANT_URL, apiKey: env.QDRANT_API_KEY });
const store = new KnowledgeVectorStore();
const collection = store.collectionOf(DIMENSIONS);
const knowledgeBase = { id: randomUUID(), dimensions: DIMENSIONS };

/** A document's chunks as points, each with a vector that tells them apart. */
function chunksOf(documentId: string, texts: string[]): EmbeddedChunk[] {
  const ids = pointIdsOf(documentId, texts);
  return texts.map((text, position) => ({
    id: ids[position],
    position,
    content: text,
    heading: null,
    page: null,
    indexedText: text,
    vector: Array.from({ length: DIMENSIONS }, (_, i) => (i === position ? 1 : 0.01)),
  }));
}

/** The ids of a document's points in the collection. */
async function pointIdsIn(documentId: string): Promise<string[]> {
  const { points } = await qdrant.scroll(collection, {
    filter: { must: [{ key: "documentId", match: { value: documentId } }] },
    limit: 100,
  });
  return points.map((point) => String(point.id)).sort();
}

/** Skipped without a Qdrant to talk to, like in CI with no compose. */
const reachable = await qdrant.getCollections().then(
  () => true,
  () => false,
);
const describeQdrant = reachable ? describe : describe.skip;

describeQdrant("KnowledgeVectorStore points (Qdrant)", () => {
  beforeAll(async () => {
    if ((await qdrant.collectionExists(collection)).exists) throw new Error(`${collection} already exists`);
    await store.ensureCollection(ctx, DIMENSIONS);
  }, 30_000);

  afterAll(async () => {
    await qdrant.deleteCollection(collection);
  });

  it("finds the vectors of the points that exist, and only those", async () => {
    const document = { id: randomUUID(), sourceId: randomUUID(), title: "Guide", url: null };
    const chunks = chunksOf(document.id, ["a", "b"]);
    await store.upsertPoints(ctx, knowledgeBase, document, chunks);
    const missing = pointIdOf(document.id, "c", 0);
    const vectors = await store.vectorsOf(ctx, knowledgeBase, [chunks[1].id, missing]);
    expect([...vectors.keys()]).toEqual([chunks[1].id]);
    expect(vectors.get(chunks[1].id)![1]).toBeCloseTo(1);
  });

  it("removes a document's stale points, keeping its others and other documents'", async () => {
    const source = randomUUID();
    const document = { id: randomUUID(), sourceId: source, title: "Guide", url: null };
    const other = { id: randomUUID(), sourceId: source, title: "Other", url: null };
    await store.upsertPoints(ctx, knowledgeBase, document, chunksOf(document.id, ["old", "kept"]));
    await store.upsertPoints(ctx, knowledgeBase, other, chunksOf(other.id, ["old"]));
    const newVersion = chunksOf(document.id, ["kept", "new"]);
    await store.upsertPoints(ctx, knowledgeBase, document, newVersion);
    await store.deleteStalePoints(
      ctx,
      knowledgeBase,
      document.id,
      newVersion.map((chunk) => chunk.id),
    );
    expect(await pointIdsIn(document.id)).toEqual(newVersion.map((chunk) => chunk.id).sort());
    expect(await pointIdsIn(other.id)).toHaveLength(1);
  });
});
