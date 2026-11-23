import { MemoryScope } from "../store/memory.store.js";

import { applyMemoryEdit, memoryToolsOf, USER_PROFILE_LIMIT } from "./memory.tools.js";

import type { CoreContext } from "../context.js";
import type { MemoryProfileStore } from "../store/memory-profile.store.js";
import type { MemoryEntry, MemoryStore, MemoryTarget } from "../store/memory.store.js";

const ctx = { owner: { userId: "u1", appId: null, externalUserId: null, name: null }, requestId: "q1" } as CoreContext;
const panelUser: MemoryTarget = { agentId: "a1", userId: "u1", appId: null, externalUserId: null };
const apiKey: MemoryTarget = { agentId: "a1", userId: null, appId: "app1", externalUserId: null };

/** Stores whose fixed memory starts as `content`, with archive memory on or off. */
function setup(content = "", enabled = true) {
  const profiles = { content };
  const added: [MemoryScope, string][] = [];
  const memoryProfileStore = {
    update: (_ctx, _target, _scope, change) => {
      profiles.content = change(profiles.content);
      return Promise.resolve(profiles.content);
    },
  } as MemoryProfileStore;
  const memoryStore = {
    enabled,
    add: (_ctx: CoreContext, _target: MemoryTarget, scope: MemoryScope, text: string) => {
      added.push([scope, text]);
      return Promise.resolve([]);
    },
    search: () => Promise.resolve<MemoryEntry[]>([{ id: "m1", text: "has a cat", scope: MemoryScope.USER }]),
  } as unknown as MemoryStore;
  const toolsOf = (target: MemoryTarget) => memoryToolsOf(ctx, target, memoryProfileStore, memoryStore);
  return { profiles, added, toolsOf };
}

describe("applyMemoryEdit", () => {
  it("adds, replaces and removes one-line entries", () => {
    let content = applyMemoryEdit("", { action: "add", text: "likes tea\nand cake" });
    content = applyMemoryEdit(content, { action: "add", text: "lives in Recife" });
    expect(content).toBe("likes tea and cake\nlives in Recife");
    content = applyMemoryEdit(content, { action: "replace", old: "Recife", text: "lives in Natal" });
    expect(applyMemoryEdit(content, { action: "remove", old: "tea" })).toBe("lives in Natal");
  });

  it("refuses an ambiguous or missing entry, and a write past the limit", () => {
    expect(() => applyMemoryEdit("a cat\na dog", { action: "remove", old: "a " })).toThrow("matches 2 entries");
    expect(() => applyMemoryEdit("a cat", { action: "remove", old: "bird" })).toThrow("matches 0 entries");
    const full = "x".repeat(USER_PROFILE_LIMIT - 2);
    expect(() => applyMemoryEdit(full, { action: "add", text: "more" })).toThrow(`/${USER_PROFILE_LIMIT} chars`);
  });
});

describe("memoryToolsOf", () => {
  it("offers writes only where there's a user, and the archive only when enabled", () => {
    const names = (target: MemoryTarget, enabled: boolean) =>
      setup("", enabled)
        .toolsOf(target)
        .map((t) => t.tool.name);
    expect(names(panelUser, true)).toEqual(["memory", "remember", "recall"]);
    expect(names(panelUser, false)).toEqual(["memory"]);
    expect(names(apiKey, true)).toEqual(["recall"]);
  });

  it("writes the user's scopes and searches them all", async () => {
    const { profiles, added, toolsOf } = setup("likes tea");
    const [memory, remember, recall] = toolsOf(panelUser);

    await expect(memory.execute({ action: "add", text: "has a cat" })).resolves.toMatchObject({ isError: false });
    expect(profiles.content).toBe("likes tea\nhas a cat");
    await remember.execute({ text: "the cat is Mimi" });
    expect(added).toEqual([[MemoryScope.USER, "the cat is Mimi"]]);
    await expect(recall.execute({ query: "pets" })).resolves.toEqual({ content: "- (user) has a cat", isError: false });
  });

  it("leaves the memory as it was on a bad edit", async () => {
    const { profiles, toolsOf } = setup("likes tea");
    const [memory] = toolsOf(panelUser);
    await expect(memory.execute({ action: "remove", old: "coffee" })).rejects.toThrow("matches 0 entries");
    expect(profiles.content).toBe("likes tea");
  });
});
