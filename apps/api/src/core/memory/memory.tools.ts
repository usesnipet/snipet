import { parseJsonSchema } from "../json-schema/json-schema.js";
import { MemoryScope } from "../store/memory-profile.store.js";

import type { LLMToolResult } from "@snipet/shared/core";
import type { CoreContext } from "../context.js";
import type { PluginSource, PluginTool } from "../plugin/runner/tool.runner.js";
import type { MemoryProfileStore, MemoryTarget } from "../store/memory-profile.store.js";

/**
 * The user's fixed memory's size, in characters (Hermes' USER.md size). A write past it
 * fails, so the agent consolidates the entries itself instead of a compaction job.
 */
export const USER_PROFILE_LIMIT = 1375;

/**
 * Tells the agent when to save, as the memory tool's description alone
 * leaves it to save too little: there's no job reading the chats afterwards.
 */
export const MEMORY_INSTRUCTIONS =
  "You remember this user across conversations only through your memory tool. " +
  "When they share something lasting (their name, preferences, how they work, " +
  "facts about their context) or ask you to remember something, save it with the memory tool " +
  "right away, without asking. Keep entries short and current: replace what changed instead of adding beside it.";

/** What the memory tools show as their plugin connection. */
const MEMORY_SOURCE: PluginSource = { id: "memory", name: "memory" };

/** The memory tool's arguments. */
type MemoryArgs = { action: "add" | "replace" | "remove"; text?: string; old?: string };

const ok = (content: string): LLMToolResult => ({ content, isError: false });

/** One entry per line, so a newline inside `text` would split it. */
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

/**
 * The index of the one entry containing `old`. Several matches throw too: the
 * agent must quote enough of the entry to name it.
 */
function entryOf(entries: string[], old: string | undefined): number {
  if (!old) throw new Error('"old" is required to replace or remove an entry');
  const found = entries.flatMap((entry, i) => (entry.includes(old) ? [i] : []));
  if (found.length !== 1) throw new Error(`"old" matches ${found.length} entries; quote exactly one`);
  return found[0];
}

/** The user's fixed memory after `args`; throws on bad arguments or past USER_PROFILE_LIMIT, so nothing is written. */
export function applyMemoryEdit(content: string, args: MemoryArgs): string {
  const entries = content ? content.split("\n") : [];
  const text = oneLine(args.text ?? "");
  if (args.action !== "remove" && !text) throw new Error(`"text" is required to ${args.action} an entry`);
  if (args.action === "add") entries.push(text);
  else if (args.action === "replace") entries[entryOf(entries, args.old)] = text;
  else entries.splice(entryOf(entries, args.old), 1);
  const next = entries.join("\n");
  if (next.length > USER_PROFILE_LIMIT) {
    throw new Error(
      `user memory would be ${next.length}/${USER_PROFILE_LIMIT} chars; merge or remove entries to make room`,
    );
  }
  return next;
}

/** The memory tool: edits the user's fixed memory, the block every run of this agent with them sees. */
function memoryTool(ctx: CoreContext, target: MemoryTarget, memoryProfileStore: MemoryProfileStore): PluginTool {
  const inputSchema = {
    type: "object",
    properties: {
      action: { type: "string", enum: ["add", "replace", "remove"] },
      text: { type: "string", description: "add: the new entry. replace: the entry's new text." },
      old: { type: "string", description: "replace and remove: a part of the entry that appears in no other." },
    },
    required: ["action"],
    additionalProperties: false,
  };
  return {
    source: MEMORY_SOURCE,
    tool: {
      name: "memory",
      description:
        "Edit your memory of this user (<user_memory>), which you see in every conversation with them: " +
        "lasting facts and preferences, one short entry each. Save what will matter next time, " +
        `not what only matters now. Limited to ${USER_PROFILE_LIMIT} characters: when full, merge or remove entries.`,
      inputSchema,
    },
    execute: async (args) => {
      const edit = parseJsonSchema<MemoryArgs>(inputSchema, args);
      const content = await memoryProfileStore.update(ctx, target, MemoryScope.USER, (current) =>
        applyMemoryEdit(current, edit),
      );
      return ok(`saved; user memory is ${content.length}/${USER_PROFILE_LIMIT} chars`);
    },
  };
}

/**
 * The memory tools a run offers. Writes reach the user's scope only: a user
 * alone mustn't change what the agent tells everyone. Without a user scope
 * (an API key call without an end user) there's none.
 */
export function memoryToolsOf(
  ctx: CoreContext,
  target: MemoryTarget,
  memoryProfileStore: MemoryProfileStore,
): PluginTool[] {
  const hasUser = target.appId ? !!target.externalUserId : !!target.userId;
  return hasUser ? [memoryTool(ctx, target, memoryProfileStore)] : [];
}
