import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";

import { MemoryScope } from "../../store/memory-profile.store.js";

import type { Agent } from "@snipet/shared";
import type { LLMMessage } from "@snipet/shared/core";
import type { CoreContext } from "../../context.js";
import type { MemoryProfile } from "../../store/memory-profile.store.js";
import type { PluginInstructions } from "./plugin.resolver.js";

/** What the system messages are built from. */
type ContextResolverOptions = {
  agent: Agent;
  instructions: PluginInstructions[];
  /** The agent's knowledge bases and when to search them; fixed per agent, so it goes before the memories. */
  knowledgeInstructions?: string | null;
  /** The fixed memories, injected after the instructions. */
  profiles: MemoryProfile[];
  /** When to save memories, put before them; fixed text, so the prefix stays cacheable. */
  memoryInstructions?: string | null;
};

/** The tag of each scope's memory; the agent's first, as it changes less often. */
const MEMORY_TAGS: [MemoryScope, string][] = [
  [MemoryScope.AGENT, "agent_memory"],
  [MemoryScope.USER, "user_memory"],
];

/** Keeps a connection name from closing the attribute or tag it is put in. */
const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const systemText = (text: string): LLMMessage => ({
  role: LLMRole.SYSTEM,
  parts: [{ type: LLMMessagePartType.TEXT, text }],
});

/**
 * The system messages of a run: the agent's name and prompt, the user's name,
 * its plugins' instructions, its knowledge bases, then the fixed memories. Least to most changing,
 * so the cached prompt prefix survives a memory write.
 */
export class ContextResolver {
  resolve(
    ctx: CoreContext,
    { agent, instructions, knowledgeInstructions, profiles, memoryInstructions }: ContextResolverOptions,
  ): LLMMessage[] {
    const system = [systemText(`Your name is ${agent.name}`)];
    if (ctx.owner.name) system.push(systemText(`The user's name is ${ctx.owner.name}`));
    if (agent.systemPrompt) system.push(systemText(agent.systemPrompt));
    for (const { source, text } of instructions) {
      system.push(systemText(`<plugin name="${escapeAttr(source.name)}">\n${text}\n</plugin>`));
    }
    if (knowledgeInstructions) system.push(systemText(knowledgeInstructions));
    if (memoryInstructions) system.push(systemText(memoryInstructions));
    for (const [scope, tag] of MEMORY_TAGS) {
      const profile = profiles.find((p) => p.scope === scope);
      if (profile) system.push(systemText(`<${tag}>\n${profile.content}\n</${tag}>`));
    }
    return system;
  }
}
