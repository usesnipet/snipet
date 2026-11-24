import { env } from "#src/env.js";
import { Injectable } from "@nestjs/common";
import { QdrantClient } from "@qdrant/js-client-rest";

import type { AppContext } from "#src/common/context/app-context.js";
import type { KnowledgeBase } from "../entities/knowledge-base.entity.js";

/** What the store needs of a base: its id is the tenant, its size picks the collection. */
type VectorTenant = Pick<KnowledgeBase, "id" | "dimensions">;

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
