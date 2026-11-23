import type { AgentSession } from "@snipet/shared";
import type { CoreContext } from "../context.js";

/** The layer a memory belongs to; on a conflict the more specific one wins (user > agent). */
export enum MemoryScope {
  USER = "user",
  AGENT = "agent",
}

/** A stored memory, tagged with the layer it came from. */
export interface MemoryEntry {
  id: string;
  text: string;
  scope: MemoryScope;
  /** Relevance to the query; only on search results. */
  score?: number;
  createdAt?: string;
}

/** Where a memory lives: the session fields that name the agent, the app and the end user. */
export type MemoryTarget = Pick<AgentSession, "agentId" | "appId" | "userId" | "externalUserId">;

/** All scopes, in order of precedence. */
export const ALL_SCOPES = [MemoryScope.USER, MemoryScope.AGENT];

/** What to search for, and where. */
export interface MemorySearchOptions {
  query: string;
  /** Defaults to every scope the target has. */
  scopes?: MemoryScope[];
  limit?: number;
}

/**
 * Where the agents' memories live. Scopes come from the target, never from
 * input, so a call can't reach another tenant's memories. Writes go straight
 * to the scope: keeping shared scopes behind the proposal flow is the caller's job.
 */
export abstract class MemoryStore {
  /** Off when memory isn't configured: the run then offers no remember/recall tools. */
  abstract readonly enabled: boolean;

  /**
   * The memories most relevant to the query across the target's scopes, best first.
   * Empty while memory is disabled, so a run never fails for lack of it.
   */
  abstract search(ctx: CoreContext, target: MemoryTarget, options: MemorySearchOptions): Promise<MemoryEntry[]>;
  /** Stores `text` verbatim, without inferring facts from it; throws when the target lacks `scope`. */
  abstract add(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope, text: string): Promise<MemoryEntry[]>;
  /** Every memory in one of the target's scopes. */
  abstract list(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope): Promise<MemoryEntry[]>;
  /** Deletes one memory; NOT_FOUND when it isn't in one of the target's scopes. */
  abstract delete(ctx: CoreContext, target: MemoryTarget, memoryId: string): Promise<void>;
  /** Deletes every memory in one of the target's scopes, e.g. an end user's on an erasure request. */
  abstract clear(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope): Promise<void>;
}
