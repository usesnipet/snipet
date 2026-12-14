import { LLMDecisionType, LLMFinishReason, LLMMessagePartType, LLMRole, LLMStreamEventType } from "@snipet/shared/core";

import { FailoverError, LLMError, LLMErrorCode, llmProviderError } from "./errors.js";
import { LLMDriverRegistry } from "./llm.registry.js";
import { LLMRunner } from "./llm.runner.js";

import type { ChatDriver, ChatStreamEvent, DecisionDriver, EmbeddingDriver } from "./driver.js";
import type { LLMManifestRegistry } from "./llm.registry.js";
import type {
  LLMDecisionRequest,
  LLMDecisionResponse,
  LLMManifest,
  LLMResponse,
  LLMStreamEvent,
  LLMTarget,
} from "@snipet/shared/core";

const reply = (text: string): LLMResponse => ({
  message: { role: LLMRole.ASSISTANT, parts: [{ type: LLMMessagePartType.TEXT, text }] },
  finishReason: LLMFinishReason.STOP,
  usage: { inputTokens: 1, outputTokens: 1 },
});

// A chat driver whose generate/stream fail with `error` (if set) or answer `key`.
function fake(key: string, error?: LLMError): ChatDriver {
  return {
    key,
    validateOptions: (o) => o,
    generate: () => (error ? Promise.reject(error) : Promise.resolve(reply(key))),
    // eslint-disable-next-line @typescript-eslint/require-await -- fake stream
    async *stream(): AsyncGenerator<ChatStreamEvent> {
      if (error) throw error;
      yield { event: LLMStreamEventType.TEXT_DELTA, data: { text: "he" } };
      yield { event: LLMStreamEventType.TEXT_DELTA, data: { text: "llo" } };
      yield {
        event: LLMStreamEventType.TOOL_CALL,
        data: { call: { id: "1", name: "t", arguments: { a: 1 } } },
      };
    },
  };
}

const decision = (model: string): LLMDecisionResponse => ({
  model,
  answers: { urgent: { type: LLMDecisionType.NOUL, noul: 0.9 } },
  usage: { inputTokens: 1, outputTokens: 0 },
});

/** A decision driver that fails with `error` (if set) or answers with the requested model. */
function fakeDecider(key: string, error?: LLMError): DecisionDriver {
  return {
    key,
    validateOptions: (o) => o,
    decide: (req) => (error ? Promise.reject(error) : Promise.resolve(decision(req.model))),
  };
}

/** A chat driver that fails with a plain Error, which is not an LLMError. */
function crash(key: string): ChatDriver {
  return {
    key,
    validateOptions: (o) => o,
    generate: () => Promise.reject(new Error("crash")),
    // eslint-disable-next-line require-yield, @typescript-eslint/require-await -- fails before yielding
    async *stream(): AsyncGenerator<ChatStreamEvent> {
      throw new Error("crash");
    },
  };
}

// Each llm "x" uses chat and decision driver "x"; "nochat" has neither; "gone" has no manifest.
const llms = {
  find: (key: string) =>
    key === "gone"
      ? undefined
      : ({
          key,
          capabilities: {
            models: { driver: "static", options: {} },
            ...(key !== "nochat" && { chat: { driver: key, options: {} }, decision: { driver: key, options: {} } }),
          },
        } as LLMManifest),
} as unknown as LLMManifestRegistry;

const runner = new LLMRunner(
  llms,
  new LLMDriverRegistry({
    chat: [
      fake("limited", llmProviderError(LLMErrorCode.RATE_LIMIT, new Error("slow down"))),
      fake("down", llmProviderError(LLMErrorCode.UNAVAILABLE, new Error("connect ECONNREFUSED 10.0.0.1"))),
      fake("nomodel", llmProviderError(LLMErrorCode.MODEL_NOT_FOUND, new Error("model gpt-x does not exist"))),
      fake("broken", new LLMError(LLMErrorCode.BAD_REQUEST, "nope")),
      fake("ok"),
    ],
    models: [],
    decision: [
      fakeDecider("limited", llmProviderError(LLMErrorCode.RATE_LIMIT, new Error("slow down"))),
      fakeDecider("ok"),
    ],
    embedding: [],
    healthCheck: [],
  }),
);
/** A run over `refs` ("llm/model"), each target with an empty connection config. */
const run = (...refs: string[]) => ({
  targets: refs.map((ref): LLMTarget => {
    const [llm, model] = ref.split("/");
    return { status: "success", llm, model, connectionId: "c1", connection: {} };
  }),
  messages: [{ role: LLMRole.USER, parts: [{ type: LLMMessagePartType.TEXT as const, text: "hi" }] }],
});

async function collect(it: AsyncIterable<LLMStreamEvent>) {
  const events: LLMStreamEvent[] = [];
  for await (const e of it) events.push(e);
  return events;
}

describe("LLMRunner", () => {
  it("fails over to the next target", async () => {
    await expect(runner.generate(run("limited/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await expect(runner.generate(run("down/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await expect(runner.generate(run("gone/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await expect(runner.generate(run("nomodel/m", "ok/m"))).resolves.toEqual(reply("ok"));
  });

  it("fails over on any LLMError, including targets that arrive unusable", async () => {
    const ok = run("ok/m").targets[0];
    const gone: LLMTarget = { status: "error", model: "m", error: "connection gone" };
    await expect(runner.generate({ ...run(), targets: [gone, ok] })).resolves.toEqual(reply("ok"));
    expect((await collect(runner.stream({ ...run(), targets: [gone, ok] })))[0]).toEqual({
      event: "llm_skipped",
      data: { model: "m", error: "connection gone" },
    });
    await expect(runner.generate(run("broken/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await expect(runner.generate(run("nochat/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await expect(runner.generate(run("limited/m"))).rejects.toBeInstanceOf(FailoverError);
    await expect(runner.generate(run("nochat/m"))).rejects.toBeInstanceOf(FailoverError);
  });

  it("logs each failed attempt with the provider's own error", async () => {
    const warnings: string[] = [];
    const logger = { log: () => {}, warn: (message: unknown) => warnings.push(String(message)), error: () => {} };
    const logged = new LLMRunner(
      llms,
      (runner as unknown as { llmDriversRegistry: LLMDriverRegistry }).llmDriversRegistry,
      logger,
    );

    await expect(logged.generate(run("down/m", "ok/m"))).resolves.toEqual(reply("ok"));
    await collect(logged.stream(run("limited/m", "ok/m")));

    expect(warnings).toEqual([
      "llm m on connection c1 failed (llm provider unavailable): connect ECONNREFUSED 10.0.0.1",
      "llm m on connection c1 failed (llm provider rate limited): slow down",
    ]);
  });

  it("decides through the first target that answers", async () => {
    const { targets } = run("limited/m", "nochat/m", "ok/jev");
    const questions: LLMDecisionRequest["questions"] = {
      urgent: { type: LLMDecisionType.NOUL, instructions: "Urgent?" },
    };
    await expect(runner.decide({ targets, state: "prod is down", questions })).resolves.toEqual(decision("jev"));
    await expect(runner.decide({ ...run("limited/m"), state: "s", questions })).rejects.toBeInstanceOf(FailoverError);
  });

  it("rethrows errors that aren't an LLMError without failing over", async () => {
    const boom = new LLMRunner(
      llms,
      new LLMDriverRegistry({ chat: [crash("boom")], models: [], decision: [], embedding: [], healthCheck: [] }),
    );
    await expect(boom.generate(run("boom/m", "ok/m"))).rejects.toThrow("crash");
  });

  it("closes the driver stream when the consumer stops early", async () => {
    let closed = false;
    const driver: ChatDriver = {
      key: "slow",
      validateOptions: (o) => o,
      generate: () => Promise.resolve(reply("slow")),
      // eslint-disable-next-line @typescript-eslint/require-await -- fake stream
      async *stream(): AsyncGenerator<ChatStreamEvent> {
        try {
          yield { event: LLMStreamEventType.TEXT_DELTA, data: { text: "a" } };
          yield { event: LLMStreamEventType.TEXT_DELTA, data: { text: "b" } };
        } finally {
          closed = true;
        }
      },
    };
    const slow = new LLMRunner(
      llms,
      new LLMDriverRegistry({ chat: [driver], models: [], decision: [], embedding: [], healthCheck: [] }),
    );
    for await (const event of slow.stream(run("slow/m"))) if (event.event === LLMStreamEventType.TEXT_DELTA) break;
    expect(closed).toBe(true);
  });

  it("skips an unavailable target in a stream without leaking its message", async () => {
    const events = await collect(runner.stream(run("down/m", "ok/m")));
    expect(events.slice(0, 2)).toEqual([
      {
        event: "llm_skipped",
        data: { model: "m", error: "llm provider unavailable" },
      },
      { event: "llm_started", data: { model: "m", connectionId: "c1" } },
    ]);
    expect(JSON.stringify(events)).not.toContain("10.0.0.1");
  });

  it("streams skip, start, events and the assembled message", async () => {
    expect(await collect(runner.stream(run("limited/m", "ok/m")))).toEqual([
      {
        event: "llm_skipped",
        data: { model: "m", error: "llm provider rate limited" },
      },
      { event: "llm_started", data: { model: "m", connectionId: "c1" } },
      { event: "text_delta", data: { text: "he" } },
      { event: "text_delta", data: { text: "llo" } },
      { event: "tool_call", data: { call: { id: "1", name: "t", arguments: { a: 1 } } } },
      {
        event: "message",
        data: {
          message: {
            role: "assistant",
            parts: [
              { type: "text", text: "hello" },
              { type: "tool_call", id: "1", name: "t", arguments: { a: 1 } },
            ],
          },
        },
      },
    ]);
    await expect(collect(runner.stream(run("limited/m")))).rejects.toBeInstanceOf(FailoverError);
  });
});

describe("LLMRunner.embed", () => {
  // Each vector is [batch number, position in the batch], to check order and batching.
  let batches = 0;
  const embedder: EmbeddingDriver = {
    key: "vec",
    validateOptions: (o) => o,
    embed: ({ inputs }) => {
      const batch = batches++;
      return Promise.resolve({
        vectors: inputs.map((_, i) => [batch, i]),
        usage: { inputTokens: inputs.length, outputTokens: 0 },
      });
    },
  };
  const short: EmbeddingDriver = {
    key: "short",
    validateOptions: (o) => o,
    embed: () => Promise.resolve({ vectors: [[1]] }),
  };
  const manifests = {
    find: (key: string) =>
      ({
        key,
        capabilities: { models: { driver: "static", options: {} }, embedding: { driver: key, options: {} } },
      }) as LLMManifest,
  } as unknown as LLMManifestRegistry;
  const embedRunner = new LLMRunner(
    manifests,
    new LLMDriverRegistry({ chat: [], models: [], decision: [], embedding: [embedder, short], healthCheck: [] }),
  );
  const target = (llm: string): LLMTarget => ({
    status: "success",
    llm,
    model: "m",
    connectionId: "c",
    connection: {},
  });

  it("embeds in batches of 32, keeping the inputs' order and summing the usage", async () => {
    batches = 0;
    const inputs = Array.from({ length: 130 }, (_, i) => `t${i}`);
    const { vectors, usage } = await embedRunner.embed({ target: target("vec"), inputs });
    expect(vectors).toHaveLength(130);
    expect([vectors[0], vectors[31], vectors[32], vectors[129]]).toEqual([
      [0, 0],
      [0, 31],
      [1, 0],
      [4, 1],
    ]);
    expect(usage).toEqual({ inputTokens: 130, outputTokens: 0 });
  });

  it("fails when the provider returns fewer vectors than inputs", async () => {
    await expect(embedRunner.embed({ target: target("short"), inputs: ["a", "b"] })).rejects.toThrow(
      "expected 2 embeddings, got 1",
    );
  });

  it("fails without failover for a target in error", async () => {
    await expect(
      embedRunner.embed({ target: { status: "error", model: "m", error: "model gone" }, inputs: ["a"] }),
    ).rejects.toThrow("model gone");
  });
});
