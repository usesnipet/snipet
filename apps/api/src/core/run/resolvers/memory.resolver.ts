import { memoryToolsOf } from "../../memory/memory.tools.js";

import type { Agent } from "@snipet/shared";
import type { CoreContext } from "../../context.js";
import type { Logger } from "../../logger.js";
import type { PluginTool } from "../../plugin/runner/tool.runner.js";
import type { MemoryProfile, MemoryProfileStore } from "../../store/memory-profile.store.js";
import type { MemoryStore, MemoryTarget } from "../../store/memory.store.js";

/** What memory brings to a run. */
export interface RunMemory {
  /** The fixed memories to inject; empty when they failed to load. */
  profiles: MemoryProfile[];
  tools: PluginTool[];
}

/**
 * The run's memory: its fixed memories, read on every run rather than frozen
 * per session since each message is its own run, and the memory tools. A
 * failed read is logged and the run goes on without them.
 */
export class MemoryResolver {
  constructor(
    private readonly memoryProfileStore: MemoryProfileStore,
    private readonly memoryStore: MemoryStore,
    private readonly logger: Logger,
  ) {}

  async resolve(ctx: CoreContext, agent: Agent): Promise<RunMemory> {
    // The owner is the session's, so no session read is needed.
    const { userId, appId, externalUserId } = ctx.owner;
    const target: MemoryTarget = { agentId: agent.id, userId, appId, externalUserId };
    let profiles: MemoryProfile[] = [];
    try {
      profiles = await this.memoryProfileStore.get(ctx, target);
    } catch (err) {
      this.logger.warn(`memory of agent ${agent.id}: ${String(err)}`);
    }
    return { profiles, tools: memoryToolsOf(ctx, target, this.memoryProfileStore, this.memoryStore) };
  }
}
