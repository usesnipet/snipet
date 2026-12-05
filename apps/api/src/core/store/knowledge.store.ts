import type { KnowledgeBase, KnowledgeSearchHit } from "@snipet/shared";
import type { CoreContext } from "../context.js";

/** What a run shows the model of a knowledge base. */
export type KnowledgeBaseInfo = Pick<KnowledgeBase, "id" | "name" | "description">;

/** The knowledge bases agents search. Ids come from the agent, never from the model. */
export abstract class KnowledgeStore {
  /** The bases among `ids` that still exist, in no particular order. */
  abstract find(ctx: CoreContext, ids: string[]): Promise<KnowledgeBaseInfo[]>;

  /** Hybrid search across `ids`, best first; at most `limit` chunks. */
  abstract search(ctx: CoreContext, ids: string[], query: string, limit: number): Promise<KnowledgeSearchHit[]>;
}
