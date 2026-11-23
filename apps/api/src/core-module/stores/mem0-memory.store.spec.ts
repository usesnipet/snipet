import { AppContext } from "#src/common/context/app-context.js";
import { CoreError, CoreErrorCode } from "#src/core/error.js";
import { MemoryScope } from "#src/core/store/memory.store.js";
import { jest } from "@jest/globals";

import { Mem0MemoryStore } from "./mem0-memory.store.js";

const ctx = AppContext.create("test");

/** A Mem0 stand-in that records which keys were used. */
function setup() {
  const fake = {
    search: jest.fn((_query: string, { filters }: { filters: { user_id: string } }) =>
      Promise.resolve({ results: [{ id: filters.user_id, memory: "fact", score: filters.user_id.length }] }),
    ),
    get: jest.fn((id: string) => Promise.resolve({ id, memory: "fact", user_id: "agent:a1:app:other:user:eve" })),
    delete: jest.fn(() => Promise.resolve({ message: "deleted" })),
    deleteAll: jest.fn((_options: { userId: string }) => Promise.resolve({ message: "deleted" })),
  };
  const store = new Mem0MemoryStore();
  Object.assign(store, { memory: fake });
  return { store, fake };
}

describe("Mem0MemoryStore", () => {
  it("searches only the scopes the session has", async () => {
    const { store, fake } = setup();
    // An API key call without an end user: no user scope.
    const target = { agentId: "a1", appId: "app1", userId: null, externalUserId: null };

    const entries = await store.search(ctx, target, { query: "q" });

    expect(fake.search.mock.calls.map(([, { filters }]) => filters.user_id)).toEqual(["agent:a1"]);
    expect(entries.map((e) => e.scope)).toEqual([MemoryScope.AGENT]);
  });

  it("keys a user under the agent, an app's end user also under the app", async () => {
    const { store, fake } = setup();
    const scopes = [MemoryScope.USER];
    await store.search(
      ctx,
      { agentId: "a1", appId: "app1", userId: null, externalUserId: "bob" },
      { query: "q", scopes },
    );
    await store.search(ctx, { agentId: "a1", appId: null, userId: "u1", externalUserId: null }, { query: "q", scopes });

    expect(fake.search.mock.calls.map(([, { filters }]) => filters.user_id)).toEqual([
      "agent:a1:app:app1:user:bob",
      "agent:a1:user:u1",
    ]);
  });

  it("won't delete another tenant's memory", async () => {
    const { store, fake } = setup();
    const target = { agentId: "a1", appId: "app1", userId: null, externalUserId: "bob" };

    await expect(store.delete(ctx, target, "m1")).rejects.toMatchObject({ code: CoreErrorCode.NOT_FOUND });
    await expect(store.delete(ctx, target, "m1")).rejects.toBeInstanceOf(CoreError);
    expect(fake.delete).not.toHaveBeenCalled();
  });

  it("clears one scope by its key", async () => {
    const { store, fake } = setup();
    await store.clear(ctx, { agentId: "a1", appId: "app1", userId: null, externalUserId: "bob" }, MemoryScope.USER);

    expect(fake.deleteAll.mock.calls).toEqual([[{ userId: "agent:a1:app:app1:user:bob" }]]);
  });
});
