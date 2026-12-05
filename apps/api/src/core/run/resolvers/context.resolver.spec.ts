import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";

import { MemoryScope } from "../../store/memory-profile.store.js";

import { ContextResolver } from "./context.resolver.js";

import type { Agent } from "@snipet/shared";
import type { CoreContext } from "../../context.js";

const ctxOf = (name: string | null) =>
  ({ owner: { userId: "u1", appId: null, externalUserId: null, name }, requestId: "q1" }) as CoreContext;
const text = (value: string) => ({ role: LLMRole.SYSTEM, parts: [{ type: LLMMessagePartType.TEXT, text: value }] });

describe("ContextResolver", () => {
  const resolver = new ContextResolver();

  it("names the agent and the user, then gives the prompt and each plugin's instructions", () => {
    const agent = { name: "Bot", systemPrompt: "Be brief." } as Agent;
    const instructions = [{ source: { id: "c1", name: 'Git"Hub<' }, text: "use search" }];
    expect(resolver.resolve(ctxOf("Ana"), { agent, instructions, profiles: [] })).toEqual([
      text("Your name is Bot"),
      text("The user's name is Ana"),
      text("Be brief."),
      text('<plugin name="Git&quot;Hub&lt;">\nuse search\n</plugin>'),
    ]);
  });

  it("leaves out an unknown user name and an empty prompt", () => {
    const agent = { name: "Bot", systemPrompt: "" } as Agent;
    expect(resolver.resolve(ctxOf(null), { agent, instructions: [], profiles: [] })).toEqual([
      text("Your name is Bot"),
    ]);
  });

  it("puts the memory instructions, then the agent's memory before the user's, after everything else", () => {
    const agent = { name: "Bot", systemPrompt: "" } as Agent;
    const updatedAt = new Date();
    const profiles = [
      { scope: MemoryScope.USER, content: "likes tea", updatedAt },
      { scope: MemoryScope.AGENT, content: "be kind", updatedAt },
    ];
    expect(resolver.resolve(ctxOf(null), { agent, instructions: [], profiles, memoryInstructions: "save" })).toEqual([
      text("Your name is Bot"),
      text("save"),
      text("<agent_memory>\nbe kind\n</agent_memory>"),
      text("<user_memory>\nlikes tea\n</user_memory>"),
    ]);
  });
});
