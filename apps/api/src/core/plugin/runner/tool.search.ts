import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";

import { parseJsonSchema } from "../../json-schema/json-schema.js";

import { safeToolName } from "./tool.runner.js";

import type { Agent } from "@snipet/shared";
import type { LLMMessage, LLMToolResult } from "@snipet/shared/core";
import type { PluginSource, PluginTool, ToolRunner } from "./tool.runner.js";

/** Up to this many granted tools, a run offers them all and no search_tools. */
export const TOOL_LIMIT = 20;

/** How many tools one search_tools call adds. */
const SEARCH_LIMIT = 10;

/** How many of the latest user messages the first pick reads, besides the agent's name and description. */
const QUERY_MESSAGES = 3;

/** BM25's usual constants: term frequency saturation and length normalization. */
const K1 = 1.2;
const B = 0.75;

/** What search_tools shows as its plugin connection. */
const SEARCH_SOURCE: PluginSource = { id: "tools", name: "tools" };

const ok = (content: string): LLMToolResult => ({ content, isError: false });

/** Lowercase words without accents; camelCase and snake_case split, so a tool's name matches its words. */
const tokensOf = (text: string) =>
  text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1);

/**
 * The `limit` tools that best match `query` by BM25 over their name, plugin
 * name and description, best first; tools matching no word are left out.
 * ponytail: lexical only, so a query in another language than the descriptions
 * misses; swap in embeddings here when that matters.
 */
export function rankTools(tools: PluginTool[], query: string, limit: number): PluginTool[] {
  const terms = [...new Set(tokensOf(query))];
  if (!terms.length || !tools.length) return [];
  const docs = tools.map(({ tool, source }) => tokensOf(`${tool.name} ${source.name} ${tool.description}`));
  const avgLength = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length || 1;
  const docFrequency = new Map<string, number>();
  for (const doc of docs) for (const term of new Set(doc)) docFrequency.set(term, (docFrequency.get(term) ?? 0) + 1);

  const scored = docs.map((doc, i) => {
    let score = 0;
    for (const term of terms) {
      const frequency = doc.filter((token) => token === term).length;
      if (!frequency) continue;
      const df = docFrequency.get(term)!;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      score += (idf * frequency * (K1 + 1)) / (frequency + K1 * (1 - B + (B * doc.length) / avgLength));
    }
    return { tool: tools[i], score };
  });
  return scored
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ tool }) => tool);
}

/** The text the first pick searches with: the agent's name and description and the latest user messages. */
function queryOf(agent: Agent, history: LLMMessage[]): string {
  const userTexts = history
    .filter((message) => message.role === LLMRole.USER)
    .slice(-QUERY_MESSAGES)
    .flatMap((message) => message.parts.flatMap((p) => (p.type === LLMMessagePartType.TEXT ? [p.text] : [])));
  return [agent.name, agent.description, ...userTexts].join("\n");
}

/** The tool names the history calls, as the models saw them. */
function calledNamesOf(history: LLMMessage[]): Set<string> {
  return new Set(
    history.flatMap((message) =>
      message.parts.flatMap((p) => (p.type === LLMMessagePartType.TOOL_CALL ? [p.name] : [])),
    ),
  );
}

/** The tools a run starts with, and the ones left for search_tools to find. */
export type ToolPick = { offered: PluginTool[]; hidden: PluginTool[] };

/**
 * Picks the granted tools a run starts with: all of them up to TOOL_LIMIT;
 * past it, the TOOL_LIMIT best for the agent and the latest user messages,
 * plus the ones the history called, so the model still sees what it used.
 */
export function pickTools(granted: PluginTool[], agent: Agent, history: LLMMessage[]): ToolPick {
  if (granted.length <= TOOL_LIMIT) return { offered: granted, hidden: [] };
  // A name with a "_2" suffix isn't matched; that tool waits for a search.
  const called = calledNamesOf(history);
  const offered = new Set(granted.filter(({ tool }) => called.has(safeToolName(tool.name))));
  for (const pluginTool of rankTools(granted, queryOf(agent, history), TOOL_LIMIT)) offered.add(pluginTool);
  return { offered: [...offered], hidden: granted.filter((pluginTool) => !offered.has(pluginTool)) };
}

/**
 * The search_tools tool: finds tools among `hidden` and adds them to
 * `toolRunner`, so the next LLM call of the run offers them too.
 */
export function searchToolOf(hidden: PluginTool[], toolRunner: ToolRunner): PluginTool {
  const inputSchema = {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "What you need a tool for, in a few English keywords, whatever language the user writes in.",
      },
    },
    required: ["query"],
    additionalProperties: false,
  };
  const remaining = new Set(hidden);
  return {
    source: SEARCH_SOURCE,
    tool: {
      name: "search_tools",
      description:
        "You see only some of the tools you can use. When none of them fits the task, search the others: " +
        "the ones found are added to your tools for your next step. " +
        "The tools are described in English, so search in English.",
      inputSchema,
    },
    execute: (args) => {
      const { query } = parseJsonSchema<{ query: string }>(inputSchema, args);
      const found = rankTools([...remaining], query, SEARCH_LIMIT);
      if (!found.length) return Promise.resolve(ok("no more tools found"));
      for (const pluginTool of found) remaining.delete(pluginTool);
      const added = toolRunner.add(found);
      return Promise.resolve(ok(`added:\n${added.map((t) => `- ${t.name}: ${t.description}`).join("\n")}`));
    },
  };
}
