import { formatHits, knowledgeInstructionsOf, knowledgeSearchToolOf, NOTHING_FOUND } from "./knowledge.tools.js";
import { KnowledgeResolver } from "../run/resolvers/knowledge.resolver.js";

import type { Agent, KnowledgeSearchHit } from "@snipet/shared";
import type { CoreContext } from "../context.js";
import type { KnowledgeStore } from "../store/knowledge.store.js";

const ctx = { owner: { userId: "u1", appId: null, externalUserId: null, name: null }, requestId: "q1" } as CoreContext;
const logger = { log() {}, warn() {}, error() {} };
const billing = { id: "kb1", name: "Billing", description: "Invoices\nand refunds" };
const hr = { id: "kb2", name: "HR", description: "" };

const hit = (title: string, extra: Partial<KnowledgeSearchHit> = {}) =>
  ({ title, content: `${title} text`, url: null, heading: null, page: null, ...extra }) as KnowledgeSearchHit;

/** A store holding `knowledgeBases`, recording the ids each search reached. */
function storeOf(knowledgeBases = [billing, hr]) {
  const searched: string[][] = [];
  const store: KnowledgeStore = {
    find: (_ctx, ids) => Promise.resolve(knowledgeBases.filter(({ id }) => ids.includes(id))),
    search: (_ctx, ids) => {
      searched.push(ids);
      return Promise.resolve([]);
    },
  };
  return { store, searched };
}

const agentWith = (...ids: string[]) =>
  ({ id: "a1", knowledgeBases: ids.map((knowledgeBaseId) => ({ agentId: "a1", knowledgeBaseId })) }) as Agent;

describe("knowledge tools", () => {
  it("numbers the hits with where they come from, and says so when there are none", () => {
    expect(formatHits([hit("a.md", { heading: "Intro", page: 2, url: "https://x/a" }), hit("b.md")])).toBe(
      "[1] a.md — Intro (page 2) https://x/a\na.md text\n\n[2] b.md\nb.md text",
    );
    expect(formatHits([])).toBe(NOTHING_FOUND);
  });

  it("lists the bases sorted, one line each", () => {
    expect(knowledgeInstructionsOf([hr, billing])).toContain("- Billing: Invoices and refunds\n- HR\n");
  });

  it("searches every base, or the one named", async () => {
    const { store, searched } = storeOf();
    const tool = knowledgeSearchToolOf(ctx, [billing, hr], store);
    expect(tool.tool.inputSchema).toMatchObject({ properties: { knowledgeBase: { enum: ["Billing", "HR"] } } });
    await tool.execute({ query: "refund" });
    await tool.execute({ query: "refund", knowledgeBase: "HR" });
    expect(searched).toEqual([["kb1", "kb2"], ["kb2"]]);
    await expect(tool.execute({ query: "x", knowledgeBase: "Other" })).rejects.toThrow();
  });

  it("has no base choice with a single base", () => {
    const tool = knowledgeSearchToolOf(ctx, [billing], storeOf().store);
    expect(tool.tool.inputSchema).not.toHaveProperty("properties.knowledgeBase");
  });
});

describe("KnowledgeResolver", () => {
  it("gives nothing without bases, or when they are gone or fail to load", async () => {
    const { store } = storeOf();
    const resolver = new KnowledgeResolver(store, logger);
    expect(await resolver.resolve(ctx, agentWith())).toEqual({ tools: [], instructions: null });
    expect(await resolver.resolve(ctx, agentWith("deleted"))).toEqual({ tools: [], instructions: null });
    const failing = new KnowledgeResolver({ find: () => Promise.reject(new Error("db down")) } as never, logger);
    expect(await failing.resolve(ctx, agentWith("kb1"))).toEqual({ tools: [], instructions: null });
  });

  it("gives the search tool and the list of bases", async () => {
    const resolved = await new KnowledgeResolver(storeOf().store, logger).resolve(ctx, agentWith("kb1"));
    expect(resolved.tools.map(({ tool }) => tool.name)).toEqual(["knowledge_search"]);
    expect(resolved.instructions).toContain("- Billing: Invoices and refunds");
  });
});
