import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { CoreError } from "#src/core/error.js";
import { jest } from "@jest/globals";
import { ForbiddenException } from "@nestjs/common";

import { LlmConnectionService } from "./llm-connection.service.js";

import type { EntityManager } from "typeorm";
import type { LlmConnectionEntity } from "./llm-connection.entity.js";

const model = (key: string) => ({ key, name: key, description: "", capabilities: [], contextWindow: 0 });

const byId: Record<string, Partial<LlmConnectionEntity>> = {
  c1: { id: "c1", llmKey: "openai", config: { apiKey: "sk-1" }, models: [model("gpt-4o")] },
  c2: { id: "c2", llmKey: "openai", config: { apiKey: "sk-2" }, models: [model("meta/llama")] },
  c3: { id: "c3", llmKey: "ollama", config: {}, models: [model("llama3")] },
  managed: {
    id: "managed",
    llmKey: "openai",
    config: { apiKey: "sk-platform" },
    models: [model("gpt-4o-mini")],
    managed: true,
  },
};

const ctx = AppContext.create("test");

function setup(hasManagedCredits = true) {
  const repo = {
    findOne: jest.fn(({ where }: { where: { id: string; llmKey?: string } }) => {
      const conn = byId[where.id];
      return Promise.resolve(conn && (where.llmKey === undefined || conn.llmKey === where.llmKey) ? conn : null);
    }),
    metadata: { name: "LlmConnection" },
  };
  // Only the repository is used by these methods.
  const service = new LlmConnectionService(
    { getRepository: () => repo } as unknown as EntityManager,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    Object.assign(new QuotaService({} as never, new QuotaPolicy()), {
      hasManagedCredits: () => Promise.resolve(hasManagedCredits),
    }),
  );
  return { service };
}

describe("LlmConnectionService.resolveTargets", () => {
  it("resolves each target to its connection's llm and config", async () => {
    const { service } = setup();
    await expect(
      service.resolveTargets(ctx, [
        { connectionId: "c1", model: "gpt-4o" },
        { connectionId: "c2", model: "meta/llama" },
        { connectionId: "c3", model: "llama3" },
      ]),
    ).resolves.toEqual([
      { status: "success", llm: "openai", model: "gpt-4o", connectionId: "c1", connection: { apiKey: "sk-1" } },
      { status: "success", llm: "openai", model: "meta/llama", connectionId: "c2", connection: { apiKey: "sk-2" } },
      { status: "success", llm: "ollama", model: "llama3", connectionId: "c3", connection: {} },
    ]);
  });

  it("marks a target unusable instead of throwing, so the runner skips it", async () => {
    const { service } = setup();
    const [missing, unsynced] = await service.resolveTargets(ctx, [
      { connectionId: "gone", model: "gpt-4o" },
      { connectionId: "c1", model: "gpt-5" },
    ]);
    expect(missing).toEqual({ status: "error", model: "gpt-4o", error: 'connection "gone" not found' });
    expect(unsynced).toEqual({ status: "error", model: "gpt-5", error: 'model "gpt-5" not found' });
  });
});

describe("LlmConnectionService managed connections", () => {
  it("skips a managed target once the month's credits are spent, keeping the tenant's own", async () => {
    const { service } = setup(false);
    const [managed, own] = await service.resolveTargets(ctx, [
      { connectionId: "managed", model: "gpt-4o-mini" },
      { connectionId: "c1", model: "gpt-4o" },
    ]);
    expect(managed).toEqual({
      status: "error",
      model: "gpt-4o-mini",
      error: "this month's managed LLM credits are used up",
    });
    expect(own).toMatchObject({ status: "success", connectionId: "c1" });
  });

  it("runs a managed target while credits remain", async () => {
    const { service } = setup(true);
    const [managed] = await service.resolveTargets(ctx, [{ connectionId: "managed", model: "gpt-4o-mini" }]);
    expect(managed).toMatchObject({ status: "success", connection: { apiKey: "sk-platform" } });
  });

  it("refuses to change or delete a managed connection", async () => {
    const { service } = setup();
    await expect(service.updateById(ctx, "managed", { name: "Mine" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.deleteById(ctx, "managed")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("never sends a managed connection's config out", () => {
    const { service } = setup();
    expect(service.mask(ctx, byId.managed as LlmConnectionEntity).config).toEqual({});
  });
});

describe("LlmConnectionService.listLLMModels", () => {
  it("reads the connection's models from the database", async () => {
    const { service } = setup();
    await expect(service.listLLMModels(ctx, "openai", "c2")).resolves.toEqual([model("meta/llama")]);
  });

  it("rejects a connection of another llm", async () => {
    const { service } = setup();
    await expect(service.listLLMModels(ctx, "openai", "c3")).rejects.toThrow(CoreError);
  });
});
