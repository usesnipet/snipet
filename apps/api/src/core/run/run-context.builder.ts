import type { Agent } from "@snipet/shared";
import type { LLMMessage, LLMTarget } from "@snipet/shared/core";
import type { CoreContext } from "../context.js";
import type { ToolRunner } from "../plugin/runner/tool.runner.js";
import type { ContextResolver } from "./resolvers/context.resolver.js";
import type { MemoryResolver } from "./resolvers/memory.resolver.js";
import type { RunPlugins } from "./resolvers/plugin.resolver.js";
import type { TargetResolver } from "./resolvers/target.resolver.js";

/** What the context is built from. */
type RunContextOptions = {
  agent: Agent;
  plugins: RunPlugins;
};

/** What every LLM call of the run is made with, before run.context changes it. */
export interface RunContext {
  /** The system messages, put before the history. */
  messages: LLMMessage[];
  /** Runs the calls, the plugins' tools and the built-in ones; its `tools` are what the models see. */
  toolRunner: ToolRunner;
  targets: LLMTarget[];
}

/**
 * Everything a run needs before its loop, besides the history: the memory,
 * the system messages, the tools and the models. Knows no hooks: the runner
 * runs run.start before it and run.context on what it returns.
 */
export class RunContextBuilder {
  constructor(
    private readonly contextResolver: ContextResolver,
    private readonly memoryResolver: MemoryResolver,
    private readonly targetResolver: TargetResolver,
  ) {}

  async build(ctx: CoreContext, { agent, plugins }: RunContextOptions): Promise<RunContext> {
    const memory = await this.memoryResolver.resolve(ctx, agent);
    const messages = this.contextResolver.resolve(ctx, {
      agent,
      instructions: plugins.instructions,
      profiles: memory.profiles,
      memoryInstructions: memory.instructions,
    });
    const targets = await this.targetResolver.resolve(ctx, agent);
    return { messages, toolRunner: plugins.tools.with(memory.tools), targets };
  }
}
