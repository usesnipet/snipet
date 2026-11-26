import { pickTools, searchToolOf } from "../plugin/runner/tool.search.js";
import { ToolRunner } from "../plugin/runner/tool.runner.js";

import type { Agent } from "@snipet/shared";
import type { LLMMessage, LLMTarget } from "@snipet/shared/core";
import type { CoreContext } from "../context.js";
import type { ContextResolver } from "./resolvers/context.resolver.js";
import type { KnowledgeResolver } from "./resolvers/knowledge.resolver.js";
import type { MemoryResolver } from "./resolvers/memory.resolver.js";
import type { RunPlugins } from "./resolvers/plugin.resolver.js";
import type { TargetResolver } from "./resolvers/target.resolver.js";

/** What the context is built from. */
type RunContextOptions = {
  agent: Agent;
  plugins: RunPlugins;
  /** The session's history; its latest user messages and its tool calls pick the tools. */
  history: LLMMessage[];
};

/** What every LLM call of the run is made with, before run.context changes it. */
export interface RunContext {
  /** The system messages, put before the history. */
  messages: LLMMessage[];
  /**
   * Runs the calls, the plugins' tools and the built-in ones; its `tools` are what the models see.
   * Grows during the run when search_tools finds more.
   */
  toolRunner: ToolRunner;
  targets: LLMTarget[];
}

/**
 * Everything a run needs before its loop, besides the history: the memory, the knowledge bases,
 * the system messages, the tools and the models. Knows no hooks: the runner
 * runs run.start before it and run.context on what it returns.
 */
export class RunContextBuilder {
  constructor(
    private readonly contextResolver: ContextResolver,
    private readonly memoryResolver: MemoryResolver,
    private readonly knowledgeResolver: KnowledgeResolver,
    private readonly targetResolver: TargetResolver,
  ) {}

  async build(ctx: CoreContext, { agent, plugins, history }: RunContextOptions): Promise<RunContext> {
    const [memory, knowledge] = await Promise.all([
      this.memoryResolver.resolve(ctx, agent),
      this.knowledgeResolver.resolve(ctx, agent),
    ]);
    const messages = this.contextResolver.resolve(ctx, {
      agent,
      instructions: plugins.instructions,
      knowledgeInstructions: knowledge.instructions,
      profiles: memory.profiles,
      memoryInstructions: memory.instructions,
    });
    const targets = await this.targetResolver.resolve(ctx, agent);
    // The built-in tools are always offered; only the plugins' are picked.
    const { offered, hidden } = pickTools(plugins.tools, agent, history);
    const toolRunner = new ToolRunner([...offered, ...memory.tools, ...knowledge.tools]);
    if (hidden.length) toolRunner.add([searchToolOf(hidden, toolRunner)]);
    return { messages, toolRunner, targets };
  }
}
