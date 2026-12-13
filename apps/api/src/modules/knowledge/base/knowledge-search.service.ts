import { Injectable } from "@nestjs/common";
import { EntityManager, In } from "typeorm";

import { LlmConnectionService } from "../../llm-connection/llm-connection.service.js";
import { KnowledgeVectorStore } from "../vector/knowledge-vector.store.js";

import { KnowledgeBaseEntity } from "./knowledge-base.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { KnowledgeSearchHit, SearchKnowledge } from "@snipet/shared";

/** RRF's constant: how much a hit's rank in its own base's list counts against the others. */
const RRF_K = 60;

/** The key of a base's embedding: bases with the same key embed a query to the same vector. */
function modelKeyOf(knowledgeBase: KnowledgeBaseEntity): string {
  return [knowledgeBase.llmConnectionId, knowledgeBase.embeddingModel, knowledgeBase.embeddingDimensions].join("\0");
}

/** The items of `list` grouped by `keyOf`, in first-seen order. */
function groupBy<T, K>(list: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of list) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

/**
 * Merges the bases' lists by RRF on each hit's rank in its own list: scores of
 * different bases come from different searches and can't be compared directly.
 */
export function fuseByRank(lists: KnowledgeSearchHit[][], limit: number): KnowledgeSearchHit[] {
  if (lists.length === 1) return lists[0].slice(0, limit);
  return lists
    .flatMap((hits) => hits.map((hit, rank) => ({ ...hit, score: 1 / (RRF_K + rank + 1) })))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Hybrid search over knowledge bases, for the agent's tool and the base's test search. */
@Injectable()
export class KnowledgeSearchService {
  constructor(
    private readonly manager: EntityManager,
    private readonly knowledgeVectorStore: KnowledgeVectorStore,
    private readonly llmConnectionService: LlmConnectionService,
  ) {}

  /**
   * Embeds the query once per distinct model, then runs one request per
   * collection (embedding size) in parallel, with one search per base.
   * Unknown base ids are ignored.
   */
  async search(
    ctx: AppContext,
    knowledgeBaseIds: string[],
    { query, limit }: SearchKnowledge,
  ): Promise<KnowledgeSearchHit[]> {
    if (!knowledgeBaseIds.length) return [];
    const knowledgeBases = await ctx
      .scopeRepository((ctx.tx ?? this.manager).getRepository(KnowledgeBaseEntity))
      .findBy({ id: In(knowledgeBaseIds) });
    const vectors = await this.embedQuery(ctx, knowledgeBases, query);
    const byDimensions = groupBy(knowledgeBases, (knowledgeBase) => knowledgeBase.dimensions);
    const lists = await Promise.all(
      [...byDimensions].map(([dimensions, group]) =>
        this.knowledgeVectorStore.search(
          ctx,
          dimensions,
          group.map((knowledgeBase) => ({
            knowledgeBaseId: knowledgeBase.id,
            vector: vectors.get(modelKeyOf(knowledgeBase))!,
          })),
          query,
          limit,
        ),
      ),
    );
    return fuseByRank(lists.flat(), limit);
  }

  // ponytail: query embedded as-is; models that want a query prefix (e5's "query: ", nomic's "search_query: ") need a per-base setting.
  /** The query's vector per model key. */
  private async embedQuery(ctx: AppContext, knowledgeBases: KnowledgeBaseEntity[], query: string) {
    const byModel = groupBy(knowledgeBases, modelKeyOf);
    const entries = await Promise.all(
      [...byModel].map(async ([key, [knowledgeBase]]) => {
        const target = { connectionId: knowledgeBase.llmConnectionId, model: knowledgeBase.embeddingModel };
        const { vectors } = await this.llmConnectionService.embed(ctx, target, [query], {
          dimensions: knowledgeBase.embeddingDimensions ?? undefined,
          purpose: "query",
        });
        return [key, vectors[0]] as const;
      }),
    );
    return new Map(entries);
  }
}
