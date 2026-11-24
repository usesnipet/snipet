import { applyMemoryEdit, memoryToolsOf, USER_PROFILE_LIMIT } from "./memory.tools.js";

import type { CoreContext } from "../context.js";
import type { MemoryProfileStore, MemoryTarget } from "../store/memory-profile.store.js";

const ctx = { owner: { userId: "u1", appId: null, externalUserId: null, name: null }, requestId: "q1" } as CoreContext;
const panelUser: MemoryTarget = { agentId: "a1", userId: "u1", appId: null, externalUserId: null };
const apiKey: MemoryTarget = { agentId: "a1", userId: null, appId: "app1", externalUserId: null };

/** A store whose fixed memory starts as `content`. */
function setup(content = "") {
  const profiles = { content };
  const memoryProfileStore = {
    update: (_ctx, _target, _scope, change) => {
      profiles.content = change(profiles.content);
      return Promise.resolve(profiles.content);
    },
  } as MemoryProfileStore;
  const toolsOf = (target: MemoryTarget) => memoryToolsOf(ctx, target, memoryProfileStore);
  return { profiles, toolsOf };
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
  it("offers the memory tool only where there's a user", () => {
    expect(
      setup()
        .toolsOf(panelUser)
        .map((t) => t.tool.name),
    ).toEqual(["memory"]);
    expect(setup().toolsOf(apiKey)).toEqual([]);
  });

  it("writes the user's fixed memory", async () => {
    const { profiles, toolsOf } = setup("likes tea");
    const [memory] = toolsOf(panelUser);
    await expect(memory.execute({ action: "add", text: "has a cat" })).resolves.toMatchObject({ isError: false });
    expect(profiles.content).toBe("likes tea\nhas a cat");
  });

  it("leaves the memory as it was on a bad edit", async () => {
    const { profiles, toolsOf } = setup("likes tea");
    const [memory] = toolsOf(panelUser);
    await expect(memory.execute({ action: "remove", old: "coffee" })).rejects.toThrow("matches 0 entries");
    expect(profiles.content).toBe("likes tea");
  });
});
