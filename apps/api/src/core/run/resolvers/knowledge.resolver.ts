import { knowledgeInstructionsOf, knowledgeSearchToolOf } from "../../knowledge/knowledge.tools.js";

import type { Agent } from "@snipet/shared";
import type { CoreContext } from "../../context.js";
import type { Logger } from "../../logger.js";
import type { PluginTool } from "../../plugin/runner/tool.runner.js";
import type { KnowledgeStore } from "../../store/knowledge.store.js";

/** What the agent's knowledge bases bring to a run. */
export interface RunKnowledge {
  tools: PluginTool[];
  /** The bases and when to search them; null without any. */
  instructions: string | null;
}

const NONE: RunKnowledge = { tools: [], instructions: null };

/**
 * The run's knowledge: the search tool and the block that lists the bases,
 * only when the agent has bases that still exist. A failed read is logged
 * and the run goes on without them.
 */
export class KnowledgeResolver {
  constructor(
    private readonly knowledgeStore: KnowledgeStore,
    private readonly logger: Logger,
  ) {}

  async resolve(ctx: CoreContext, agent: Agent): Promise<RunKnowledge> {
    const ids = agent.knowledgeBases.map(({ knowledgeBaseId }) => knowledgeBaseId);
    if (!ids.length) return NONE;
    try {
      const knowledgeBases = await this.knowledgeStore.find(ctx, ids);
      if (!knowledgeBases.length) return NONE;
      return {
        tools: [knowledgeSearchToolOf(ctx, knowledgeBases, this.knowledgeStore)],
        instructions: knowledgeInstructionsOf(knowledgeBases),
      };
    } catch (err) {
      this.logger.warn(`knowledge bases of agent ${agent.id}: ${String(err)}`);
      return NONE;
    }
  }
}
