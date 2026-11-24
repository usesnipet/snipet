import type { AgentSession } from "@snipet/shared";
import type { CoreContext } from "../context.js";

/** The layer a memory belongs to; on a conflict the more specific one wins (user > agent). */
export enum MemoryScope {
  USER = "user",
  AGENT = "agent",
}

/** All scopes, in order of precedence. */
export const ALL_SCOPES = [MemoryScope.USER, MemoryScope.AGENT];

/** Where a memory lives: the session fields that name the agent, the app and the end user. */
export type MemoryTarget = Pick<AgentSession, "agentId" | "appId" | "userId" | "externalUserId">;

/** One scope's fixed memory: a short block injected into every run. */
export interface MemoryProfile {
  scope: MemoryScope;
  content: string;
  updatedAt: Date;
}

/**
 * Where the fixed memories live, one per scope: the agent's, shared by all its
 * users, and the user's, kept per agent so one agent's notes about a user
 * don't leak into another's. Scopes come from the target, never from input,
 * so a call can't reach another tenant's memory; size limits and who may
 * write a shared scope are the caller's rules.
 */
export abstract class MemoryProfileStore {
  /** The target's profiles in `scopes` (all by default), in one read for the run's context; scopes never written are left out. */
  abstract get(ctx: CoreContext, target: MemoryTarget, scopes?: MemoryScope[]): Promise<MemoryProfile[]>;

  /**
   * Rewrites one scope's content through `change` and returns the result.
   * Atomic: concurrent writers wait for each other instead of losing edits,
   * and a `change` that throws leaves the content as it was. Empty content
   * deletes the profile. Throws when the target lacks `scope`.
   */
  abstract update(
    ctx: CoreContext,
    target: MemoryTarget,
    scope: MemoryScope,
    change: (content: string) => string,
  ): Promise<string>;
}
