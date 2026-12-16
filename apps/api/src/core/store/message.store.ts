import type { AgentMessage, AgentRun } from "@snipet/shared";
import type { LLMMessage } from "@snipet/shared/core";
import type { CoreContext } from "../context.js";

/** A stored message with who wrote it: null for the agent's, or when there's no one to name. */
export type HistoryMessage = AgentMessage & { author: { id: string; name: string } | null };

/** Where a run reads its session's history and stores the messages it produces. */
export abstract class MessageStore {
  /**
   * The messages of the session's last `previousRuns` finished runs, oldest
   * run first, then the run's own. Runs going at the same time are left out,
   * their answers being incomplete; each run's messages come together, as
   * runs that overlapped stored theirs interleaved.
   */
  abstract listRecent(ctx: CoreContext, run: AgentRun, previousRuns: number): Promise<HistoryMessage[]>;

  /** Stores a message of the run; `model` is the "llm/model" that wrote an assistant message. */
  abstract add(ctx: CoreContext, run: AgentRun, message: LLMMessage, model: string | null): Promise<AgentMessage>;
}
