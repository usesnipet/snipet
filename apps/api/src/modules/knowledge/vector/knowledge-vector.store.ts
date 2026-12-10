import { env } from "#src/env.js";
import { Injectable } from "@nestjs/common";
import { QdrantClient } from "@qdrant/js-client-rest";
import { createHash } from "node:crypto";

import type { AppContext } from "#src/common/context/app-context.js";
import type { KnowledgeSearchHit } from "@snipet/shared";
import type { KnowledgeBaseEntity } from "../base/knowledge-base.entity.js";
import type { KnowledgeDocumentEntity } from "../document/knowledge-document.entity.js";
import type { DocumentChunk } from "../document/ingestion/document.extractor.js";

/** What the store needs of a base: its id is the tenant, its size picks the collection. */
type VectorTenant = Pick<KnowledgeBaseEntity, "id" | "dimensions">;

/** A chunk ready to store: its text to show, the text that was embedded, and its vector. */
export interface EmbeddedChunk extends DocumentChunk {
  /** What was embedded and goes to BM25: the content under the document's title and heading. */
  indexedText: string;
  vector: number[];
}

/** Points per upsert request. */
const UPSERT_BATCH = 64;

/** Most distinct values a facet lists. */
// ponytail: one facet call per listing; page with a filter if a collection ever holds more bases, or a base more sources.
const FACET_LIMIT = 10_000;

/**
 * How Qdrant turns text into the BM25 vector, the same for every language so
 * one base can mix them: a tokenizer that splits CJK too, no stemmer and no
 * stop words (IDF already weighs common words down, and merging several
 * languages' lists would drop real words, like English "die" for German),
 * and accents folded, so "locacao" finds "locação". Plurals and conjugations
 * don't match; the dense vector covers those. Documents and queries must use
 * the same options, or their terms won't line up.
 */
export const BM25_OPTIONS = {
  tokenizer: "multilingual",
  stemmer: { type: "none" },
  stopwords: { languages: [], custom: [] },
  ascii_folding: true,
} as const;

/** The BM25 vector of `text`, computed by Qdrant. */
export function bm25Of(text: string) {
  return { text, model: "qdrant/bm25", options: BM25_OPTIONS };
}

/** Namespace of the point ids (UUID v5), so a chunk's id only depends on its document and position. */
const POINT_NAMESPACE = Buffer.from("6f1c2a4e8b3d4f7a9c2e5b8d1a3f6c9e", "hex");

/** The facet's values that still have points: an exact facet keeps listing a deleted value with a count of 0. */
function valuesOf(hits: { value: string | number | boolean; count: number }[]): string[] {
  return hits.filter((hit) => hit.count > 0).map((hit) => String(hit.value));
}

/** The id of a document's chunk: the same on every reindex, so an upsert overwrites instead of duplicating. */
export function pointIdOf(documentId: string, position: number): string {
  const hash = createHash("sha1").update(POINT_NAMESPACE).update(`${documentId}:${position}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The chunks and vectors of the knowledge bases. One Qdrant collection per
 * embedding size, shared by every base of that size whatever its model, with
 * the base's id as the tenant. Vectors of different models are never compared
 * because every request is filtered by a single base, so this is the only
 * place that builds Qdrant filters.
 */
@Injectable()
export class KnowledgeVectorStore {
  /** Made on first use: the client checks the server's version as soon as it is built. */
  private qdrantClient?: QdrantClient;

  /** The collection holding every base of this embedding size. */
  collectionOf(dimensions: number): string {
    return `kb_${dimensions}`;
  }

  /**
   * Creates the collection for this size unless it exists: a dense vector,
   * a BM25 sparse vector whose IDF Qdrant computes, and one HNSW graph per
   * base instead of a global one, which would mix models and never be used
   * unfiltered.
   */
  async ensureCollection(_ctx: AppContext, dimensions: number): Promise<void> {
    const collection = this.collectionOf(dimensions);
    if ((await this.client().collectionExists(collection)).exists) return;
    try {
      await this.client().createCollection(collection, {
        vectors: { dense: { size: dimensions, distance: "Cosine" } },
        sparse_vectors: { bm25: { modifier: "idf" } },
        hnsw_config: { m: 0, payload_m: 16 },
      });
    } catch (error) {
      // Another base of the same size created it first.
      if ((await this.client().collectionExists(collection)).exists) return;
      throw error;
    }
    const indexes = [
      { field_name: "knowledgeBaseId", field_schema: { type: "keyword", is_tenant: true } },
      { field_name: "documentId", field_schema: "keyword" },
      { field_name: "sourceId", field_schema: "keyword" },
      { field_name: "position", field_schema: "integer" },
    ] as const;
    for (const index of indexes) await this.client().createPayloadIndex(collection, { ...index, wait: true });
  }

  /**
   * Replaces a document's points with `chunks`. The new ones overwrite the
   * same positions first, then the positions past the end are removed, so
   * the document is never missing from search while it is reindexed.
   */
  async upsertDocument(
    _ctx: AppContext,
    knowledgeBase: VectorTenant,
    document: Pick<KnowledgeDocumentEntity, "id" | "sourceId" | "title" | "url">,
    chunks: EmbeddedChunk[],
  ): Promise<void> {
    const collection = this.collectionOf(knowledgeBase.dimensions);
    const tenant = this.tenantCondition(knowledgeBase.id);
    for (let start = 0; start < chunks.length; start += UPSERT_BATCH) {
      const points = chunks.slice(start, start + UPSERT_BATCH).map((chunk, index) => {
        const position = start + index;
        return {
          id: pointIdOf(document.id, position),
          vector: {
            dense: chunk.vector,
            bm25: bm25Of(chunk.indexedText),
          },
          payload: {
            [tenant.key]: tenant.match.value,
            documentId: document.id,
            sourceId: document.sourceId,
            position,
            content: chunk.content,
            title: document.title,
            url: document.url,
            heading: chunk.heading,
            page: chunk.page,
          },
        };
      });
      await this.client().upsert(collection, { wait: true, points });
    }
    await this.client().delete(collection, {
      wait: true,
      filter: {
        must: [
          tenant,
          { key: "documentId", match: { value: document.id } },
          { key: "position", range: { gte: chunks.length } },
        ],
      },
    });
  }

  /**
   * One hybrid search per base, all in a single request to the collection of
   * `dimensions`: each with its own model's vector and filtered by its base
   * alone, so vectors of different models are never compared. Dense and BM25
   * candidates are fused by Qdrant with RRF. Returns each base's hits, best first.
   */
  async search(
    _ctx: AppContext,
    dimensions: number,
    searches: { knowledgeBaseId: string; vector: number[] }[],
    query: string,
    limit: number,
  ): Promise<KnowledgeSearchHit[][]> {
    const collection = this.collectionOf(dimensions);
    if (!(await this.client().collectionExists(collection)).exists) return searches.map(() => []);
    const candidates = Math.max(limit * 4, 50);
    const results = await this.client().queryBatch(collection, {
      searches: searches.map(({ knowledgeBaseId, vector }) => ({
        prefetch: [
          { query: vector, using: "dense", limit: candidates },
          { query: bm25Of(query), using: "bm25", limit: candidates },
        ],
        query: { fusion: "rrf" as const },
        filter: { must: [this.tenantCondition(knowledgeBaseId)] },
        limit,
        with_payload: ["knowledgeBaseId", "documentId", "title", "url", "heading", "page", "content"],
      })),
    });
    return results.map(({ points }) =>
      points.map(({ payload, score }) => ({ ...(payload as Omit<KnowledgeSearchHit, "score">), score })),
    );
  }

  /** Removes one document's points. */
  async deleteDocument(ctx: AppContext, knowledgeBase: VectorTenant, documentId: string): Promise<void> {
    await this.deletePoints(ctx, knowledgeBase, [{ key: "documentId", match: { value: documentId } }]);
  }

  /** The sizes that have a collection, i.e. the `kb_<dimensions>` collections. */
  async collectionSizes(_ctx: AppContext): Promise<number[]> {
    const { collections } = await this.client().getCollections();
    return collections.flatMap(({ name }) => {
      const match = /^kb_(\d+)$/.exec(name);
      return match ? [Number(match[1])] : [];
    });
  }

  /** The bases with points in the collection of this size. Listing every tenant is the one request without a base filter. */
  async knowledgeBaseIdsIn(_ctx: AppContext, dimensions: number): Promise<string[]> {
    const { hits } = await this.client().facet(this.collectionOf(dimensions), {
      key: "knowledgeBaseId",
      limit: FACET_LIMIT,
      exact: true,
    });
    return valuesOf(hits);
  }

  /** The sources with points in the base. */
  async sourceIdsOf(_ctx: AppContext, knowledgeBase: VectorTenant): Promise<string[]> {
    const { hits } = await this.client().facet(this.collectionOf(knowledgeBase.dimensions), {
      key: "sourceId",
      limit: FACET_LIMIT,
      exact: true,
      filter: { must: [this.tenantCondition(knowledgeBase.id)] },
    });
    return valuesOf(hits);
  }

  /** Removes the base's points. */
  async deleteKnowledgeBase(ctx: AppContext, knowledgeBase: VectorTenant): Promise<void> {
    await this.deletePoints(ctx, knowledgeBase);
  }

  /** Removes the points of one source of the base. */
  async deleteSource(ctx: AppContext, knowledgeBase: VectorTenant, sourceId: string): Promise<void> {
    await this.deletePoints(ctx, knowledgeBase, [{ key: "sourceId", match: { value: sourceId } }]);
  }

  /** Deletes the base's points matching `conditions`, in its collection if that exists. */
  private async deletePoints(
    _ctx: AppContext,
    knowledgeBase: VectorTenant,
    conditions: { key: string; match: { value: string } }[] = [],
  ): Promise<void> {
    const collection = this.collectionOf(knowledgeBase.dimensions);
    const { exists } = await this.client().collectionExists(collection);
    if (!exists) return;
    await this.client().delete(collection, {
      wait: true,
      filter: { must: [this.tenantCondition(knowledgeBase.id), ...conditions] },
    });
  }

  private client(): QdrantClient {
    return (this.qdrantClient ??= new QdrantClient({ url: env.QDRANT_URL, apiKey: env.QDRANT_API_KEY }));
  }

  /** The filter every request carries: without it, a request would reach other bases. */
  private tenantCondition(knowledgeBaseId: string) {
    if (!knowledgeBaseId) throw new Error("a Qdrant request needs a knowledge base id");
    return { key: "knowledgeBaseId", match: { value: knowledgeBaseId } };
  }
}
