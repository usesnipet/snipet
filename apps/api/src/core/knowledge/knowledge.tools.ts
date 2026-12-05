import { parseJsonSchema } from "../json-schema/json-schema.js";

import type { KnowledgeSearchHit } from "@snipet/shared";
import type { CoreContext } from "../context.js";
import type { PluginSource, PluginTool } from "../plugin/runner/tool.runner.js";
import type { KnowledgeBaseInfo, KnowledgeStore } from "../store/knowledge.store.js";

/** Chunks per search: enough to answer, few enough to keep the context small. */
export const KNOWLEDGE_SEARCH_LIMIT = 8;

/** What the knowledge tool shows as its plugin connection. */
const KNOWLEDGE_SOURCE: PluginSource = { id: "knowledge", name: "knowledge" };

/** Said instead of an empty list, so the model doesn't take silence as leave to guess. */
export const NOTHING_FOUND =
  "Nothing found in the knowledge bases for this query. Try other words, or tell the user you couldn't find it; don't make it up.";

type KnowledgeSearchArgs = { query: string; knowledgeBase?: string };

/** Keeps a name from breaking out of the line it is listed on. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The hits as numbered blocks the model can cite: `[n] title — heading (page) url`, then the text. */
export function formatHits(hits: KnowledgeSearchHit[]): string {
  if (!hits.length) return NOTHING_FOUND;
  return hits
    .map((hit, index) => {
      const where = [
        hit.heading && ` — ${hit.heading}`,
        hit.page != null && ` (page ${hit.page})`,
        hit.url && ` ${hit.url}`,
      ];
      return `[${index + 1}] ${hit.title}${where.filter(Boolean).join("")}\n${hit.content}`;
    })
    .join("\n\n");
}

/**
 * The system block listing the agent's bases and when to search them. Sorted
 * by name and free of anything per run, so the cached prompt prefix holds.
 */
export function knowledgeInstructionsOf(knowledgeBases: KnowledgeBaseInfo[]): string {
  const list = [...knowledgeBases]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, description }) => `- ${oneLine(name)}${description ? `: ${oneLine(description)}` : ""}`);
  return (
    `<knowledge_bases>\n${list.join("\n")}\n</knowledge_bases>\n` +
    "Before answering a question these knowledge bases may cover, search them with knowledge_search instead of " +
    "answering from memory. Base the answer on what it returns and cite the passages you used as [n] with their title. " +
    "If nothing relevant comes back, say so rather than guessing."
  );
}

/** The knowledge_search tool over the agent's bases; one base by name when it has several. */
export function knowledgeSearchToolOf(
  ctx: CoreContext,
  knowledgeBases: KnowledgeBaseInfo[],
  knowledgeStore: KnowledgeStore,
): PluginTool {
  const names = [...new Set(knowledgeBases.map(({ name }) => name))].sort();
  const inputSchema = {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "What to look for, as a question or keywords. Include exact terms (codes, names) when known.",
      },
      ...(names.length > 1 && {
        knowledgeBase: { type: "string", enum: names, description: "Search only this base; leave out to search all." },
      }),
    },
    required: ["query"],
    additionalProperties: false,
  };
  return {
    source: KNOWLEDGE_SOURCE,
    tool: {
      name: "knowledge_search",
      description:
        "Search the knowledge bases listed in <knowledge_bases> and get the most relevant passages, numbered to cite.",
      inputSchema,
    },
    execute: async (args) => {
      const { query, knowledgeBase } = parseJsonSchema<KnowledgeSearchArgs>(inputSchema, args);
      const ids = knowledgeBases.filter(({ name }) => !knowledgeBase || name === knowledgeBase).map(({ id }) => id);
      const hits = await knowledgeStore.search(ctx, ids, query, KNOWLEDGE_SEARCH_LIMIT);
      return { content: formatHits(hits), isError: false };
    },
  };
}
