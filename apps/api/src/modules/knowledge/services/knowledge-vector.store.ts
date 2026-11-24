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
  private readonly qdrantClient = new QdrantClient({ url: env.QDRANT_URL, apiKey: env.QDRANT_API_KEY });

  /** The collection holding every base of this embedding size. */
  collectionOf(dimensions: number): string {
    return `kb_${dimensions}`;
  }

  /** Removes the base's points; a base never embedded has none. */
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
    if (knowledgeBase.dimensions === null) return;
    const collection = this.collectionOf(knowledgeBase.dimensions);
    const { exists } = await this.qdrantClient.collectionExists(collection);
    if (!exists) return;
    await this.qdrantClient.delete(collection, {
      wait: true,
      filter: { must: [this.tenantCondition(knowledgeBase.id), ...conditions] },
    });
  }

  /** The filter every request carries: without it, a request would reach other bases. */
  private tenantCondition(knowledgeBaseId: string) {
    if (!knowledgeBaseId) throw new Error("a Qdrant request needs a knowledge base id");
    return { key: "knowledgeBaseId", match: { value: knowledgeBaseId } };
  }
}
