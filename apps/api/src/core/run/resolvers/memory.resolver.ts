import { MEMORY_INSTRUCTIONS, memoryToolsOf } from "../../memory/memory.tools.js";

import type { Agent } from "@snipet/shared";
import type { CoreContext } from "../../context.js";
import type { Logger } from "../../logger.js";
import type { PluginTool } from "../../plugin/runner/tool.runner.js";
import type { MemoryProfile, MemoryProfileStore, MemoryTarget } from "../../store/memory-profile.store.js";

/** What memory brings to a run. */
export interface RunMemory {
  /** The fixed memories to inject; empty when they failed to load. */
  profiles: MemoryProfile[];
  tools: PluginTool[];
  /** When to use the memory tools; null when the run has no memory tool to write with. */
  instructions: string | null;
}

/**
 * The run's memory: its fixed memories, read on every run rather than frozen
 * per session since each message is its own run, and the memory tools. A
 * failed read is logged and the run goes on without them.
 */
export class MemoryResolver {
  constructor(
    private readonly memoryProfileStore: MemoryProfileStore,
    private readonly logger: Logger,
  ) {}

  async resolve(ctx: CoreContext, agent: Agent): Promise<RunMemory> {
    // The owner is the session's, so no session read is needed.
    const target: MemoryTarget = { agentId: agent.id, userId: ctx.owner.userId, endUserId: ctx.endUserId };
    let profiles: MemoryProfile[] = [];
    try {
      profiles = await this.memoryProfileStore.get(ctx, target);
    } catch (err) {
      const { userId, endUserId } = target;
      this.logger.warn(`memory of agent ${agent.id} with user ${userId}, end user ${endUserId}: ${String(err)}`);
    }
    const tools = memoryToolsOf(ctx, target, this.memoryProfileStore);
    const canWrite = tools.some(({ tool }) => tool.name === "memory");
    return { profiles, tools, instructions: canWrite ? MEMORY_INSTRUCTIONS : null };
  }
}
