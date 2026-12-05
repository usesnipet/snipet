import { AgentRunStatus, RunEventType } from "@snipet/shared";
import {
  hookHandlerSchema,
  HookAction,
  HookName,
  LLMMessagePartType,
  LLMRole,
  LLMStreamEventType,
} from "@snipet/shared/core";

import { HookRunner } from "../plugin/runner/hook.runner.js";

import { AgentRunner } from "./agent.runner.js";
import { ContextResolver } from "./resolvers/context.resolver.js";
import { KnowledgeResolver } from "./resolvers/knowledge.resolver.js";
import { RunContextBuilder } from "./run-context.builder.js";
import { RunEvents } from "./run.events.js";

import type { Agent, AgentMessage, AgentRun, RunEvent } from "@snipet/shared";
import type { HookEvent, LLMMessage, LLMStreamEvent } from "@snipet/shared/core";
import type { CoreContext } from "../context.js";
import type { LLMRunner } from "../llm/llm.runner.js";
import type { HookDriver } from "../plugin/driver.js";
import type { BoundHandler } from "../plugin/runner/hook.runner.js";
import type { KnowledgeStore } from "../store/knowledge.store.js";
import type { MessageStore } from "../store/message.store.js";
import type { RunOutcome, RunStore } from "../store/run.store.js";
import type { LLMCall, UsageStore } from "../store/usage.store.js";
import type { HistoryResolver } from "./resolvers/history.resolver.js";
import type { MemoryResolver } from "./resolvers/memory.resolver.js";
import type { PluginResolver } from "./resolvers/plugin.resolver.js";
import type { TargetResolver } from "./resolvers/target.resolver.js";

const ctx = { owner: { userId: "u1", appId: null, externalUserId: null, name: null }, requestId: "q1" } as CoreContext;
const agent = {
  name: "Bot",
  systemPrompt: "",
  maxTurns: 3,
  llms: [],
  pluginConnections: [],
  knowledgeBases: [],
} as unknown as Agent;
const run = { id: "r1", sessionId: "s1", createdAt: new Date("2026-10-16T14:32:05.123Z") } as AgentRun;
const logger = { log() {}, warn() {}, error() {} };
const user: LLMMessage = { role: LLMRole.USER, parts: [{ type: LLMMessagePartType.TEXT, text: "hi" }] };

const text = (value: string): LLMMessage => ({
  role: LLMRole.ASSISTANT,
  parts: [{ type: LLMMessagePartType.TEXT, text: value }],
});
const toolCall = (name: string, args: Record<string, unknown> = {}): LLMMessage => ({
  role: LLMRole.ASSISTANT,
  parts: [{ type: LLMMessagePartType.TOOL_CALL, id: `call-${name}`, name, arguments: args }],
});

/** A hook handler of plugin "p" on `hook` that answers with `reply`. */
function hookOn(hook: HookName, reply: (event: HookEvent) => unknown): BoundHandler {
  const driver = { handle: (event: HookEvent) => Promise.resolve(reply(event)) } as unknown as HookDriver;
  return {
    plugin: { id: "p", name: "P" },
    hook,
    handler: hookHandlerSchema.parse({}),
    driver,
    options: {},
    settings: {},
  };
}

/**
 * A runner whose model answers each turn with the next of `replies`, with `handlers`, a "search" tool,
 * and the knowledge bases `knowledgeStore` holds, if given.
 */
function setup(
  replies: LLMMessage[],
  handlers: BoundHandler[] = [],
  plugins: "ok" | "fail" = "ok",
  knowledgeStore?: KnowledgeStore,
) {
  const requests: { messages: LLMMessage[]; tools: { name: string }[] }[] = [];
  const saved: AgentMessage[] = [];
  const outcomes: RunOutcome[] = [];
  const events: RunEvent[] = [];
  const executed: string[] = [];
  const recorded: LLMCall[] = [];
  const runEvents = new RunEvents();

  const tools = [
    {
      tool: { name: "search", description: "", inputSchema: {} },
      source: { id: "p", name: "P" },
      execute: () => {
        executed.push("search");
        return Promise.resolve({ content: "found", isError: false });
      },
    },
  ];
  const pluginResolver = {
    resolve: () =>
      plugins === "fail"
        ? Promise.reject(new Error("db down"))
        : Promise.resolve({
            tools,
            hooks: new HookRunner(handlers, { run, agent, owner: ctx.owner }, logger),
            denied: [],
            instructions: [],
          }),
  } as unknown as PluginResolver;
  const llmRunner = {
    // eslint-disable-next-line @typescript-eslint/require-await -- fake stream
    async *stream(request: { messages: LLMMessage[]; tools: { name: string }[] }): AsyncGenerator<LLMStreamEvent> {
      requests.push(request);
      const message = replies.shift()!;
      yield { event: LLMStreamEventType.LLM_STARTED, data: { model: "m", connectionId: "c1" } };
      yield { event: LLMStreamEventType.USAGE, data: { usage: { inputTokens: 2, outputTokens: 1 } } };
      yield { event: LLMStreamEventType.MESSAGE, data: { message } };
    },
  } as unknown as LLMRunner;
  const messageStore: MessageStore = {
    listRecent: () => Promise.resolve([]),
    add: (_ctx, { id: runId, sessionId }, message, model) => {
      const stored = { ...message, id: saved.length + 1, runId, sessionId, model, createdAt: new Date() };
      saved.push(stored);
      return Promise.resolve(stored);
    },
  };
  const runStore: RunStore = {
    finish: (_ctx, id, outcome) => {
      outcomes.push(outcome);
      return Promise.resolve({ ...run, id, ...outcome });
    },
  };
  const usageStore: UsageStore = {
    record: (_ctx, _agent, _run, call) => {
      recorded.push(call);
      return Promise.resolve();
    },
  };
  const runner = new AgentRunner(
    runEvents,
    { resolve: () => Promise.resolve([user]) } as unknown as HistoryResolver,
    pluginResolver,
    new RunContextBuilder(
      new ContextResolver(),
      { resolve: () => Promise.resolve({ profiles: [], tools: [], instructions: null }) } as unknown as MemoryResolver,
      new KnowledgeResolver(knowledgeStore ?? ({} as KnowledgeStore), logger),
      { resolve: () => Promise.resolve([]) } as unknown as TargetResolver,
    ),
    messageStore,
    runStore,
    usageStore,
    llmRunner,
    logger,
  );
  const runAgent = knowledgeStore ? { ...agent, knowledgeBases: [{ agentId: "a1", knowledgeBaseId: "kb1" }] } : agent;
  const start = async () => {
    const running = runner.run(ctx, runAgent, run);
    runEvents.subscribe(run.id, (event) => events.push(event));
    await running;
  };
  return { start, saved, outcomes, events, executed, recorded, requests };
}

describe("AgentRunner", () => {
  it("completes on a reply without tool calls, storing and streaming it", async () => {
    const { start, saved, outcomes, events } = setup([text("hello")]);
    await start();
    expect(saved.map((m) => m.parts)).toEqual([text("hello").parts]);
    expect(outcomes).toEqual([{ status: AgentRunStatus.COMPLETED, error: null, turns: 1 }]);
    expect(events.map((e) => e.event)).toEqual([RunEventType.MESSAGE, RunEventType.RUN_FINISHED]);
  });

  it("runs the tools the model calls and feeds their results back", async () => {
    const { start, saved, outcomes, executed } = setup([toolCall("search"), text("done")]);
    await start();
    expect(executed).toEqual(["search"]);
    expect(saved.map((m) => m.role)).toEqual([LLMRole.ASSISTANT, LLMRole.TOOL, LLMRole.ASSISTANT]);
    expect(saved[1].parts).toEqual([
      { type: LLMMessagePartType.TOOL_RESULT, toolCallId: "call-search", content: "found", isError: false },
    ]);
    expect(outcomes[0]).toMatchObject({ status: AgentRunStatus.COMPLETED, turns: 2 });
  });

  it("records the usage of each LLM call, but not of a reply a hook gave in the model's place", async () => {
    const called = setup([toolCall("search"), text("done")]);
    await called.start();
    const usage = { inputTokens: 2, outputTokens: 1 };
    expect(called.recorded).toEqual([
      { connectionId: "c1", model: "m", usage },
      { connectionId: "c1", model: "m", usage },
    ]);

    const respond = hookOn(HookName.LLM_REQUEST, () => ({ action: HookAction.RESPOND, result: text("canned") }));
    const answered = setup([], [respond]);
    await answered.start();
    expect(answered.saved.map((m) => m.parts)).toEqual([text("canned").parts]);
    expect(answered.recorded).toEqual([]);
  });

  it("answers a denied call with the reason, without running the tool", async () => {
    const deny = hookOn(HookName.TOOL_BEFORE, () => ({ action: HookAction.DENY, reason: "not allowed" }));
    const { start, saved, executed } = setup([toolCall("search"), text("ok")], [deny]);
    await start();
    expect(executed).toEqual([]);
    expect(saved[1].parts).toEqual([
      { type: LLMMessagePartType.TOOL_RESULT, toolCallId: "call-search", content: "not allowed", isError: true },
    ]);
  });

  it("fails with a hook's stop reason, and still runs run.end", async () => {
    const ends: unknown[] = [];
    const stop = hookOn(HookName.RUN_START, () => ({ action: HookAction.STOP, reason: "over budget" }));
    const end = hookOn(HookName.RUN_END, (event) => {
      ends.push(event.payload);
      return { action: HookAction.CONTINUE };
    });
    const { start, outcomes } = setup([text("never")], [stop, end]);
    await start();
    expect(outcomes).toEqual([{ status: AgentRunStatus.FAILED, error: "over budget", turns: 0 }]);
    expect(ends).toEqual([expect.objectContaining({ status: AgentRunStatus.FAILED, error: "over budget" })]);
  });

  it("stops at maxTurns while the model keeps calling tools, and hides unexpected errors", async () => {
    const looping = setup([toolCall("search"), toolCall("search"), toolCall("search")]);
    await looping.start();
    expect(looping.outcomes[0]).toMatchObject({ status: AgentRunStatus.MAX_TURNS, turns: 3 });

    const broken = setup([], [], "fail");
    await broken.start();
    expect(broken.outcomes).toEqual([{ status: AgentRunStatus.FAILED, error: "internal error", turns: 0 }]);
  });

  it("offers knowledge_search with the agent's bases and feeds the passages back", async () => {
    const searched: string[] = [];
    const knowledgeStore: KnowledgeStore = {
      find: () => Promise.resolve([{ id: "kb1", name: "Billing", description: "Invoices and refunds" }]),
      search: (_ctx, ids, query) => {
        searched.push(`${ids.join()}:${query}`);
        return Promise.resolve([
          {
            knowledgeBaseId: "kb1",
            documentId: "d1",
            title: "faturas.md",
            url: null,
            heading: "Cancelar",
            page: null,
            content: "Abra a fatura e clique em Cancelar.",
            score: 1,
          },
        ]);
      },
    };
    const { start, saved, requests } = setup(
      [toolCall("knowledge_search", { query: "cancelar fatura" }), text("done")],
      [],
      "ok",
      knowledgeStore,
    );
    await start();
    expect(requests[0].tools.map((tool) => tool.name)).toContain("knowledge_search");
    expect(JSON.stringify(requests[0].messages)).toContain("Billing: Invoices and refunds");
    expect(searched).toEqual(["kb1:cancelar fatura"]);
    expect(saved[1].parts).toEqual([
      {
        type: LLMMessagePartType.TOOL_RESULT,
        toolCallId: "call-knowledge_search",
        content: "[1] faturas.md — Cancelar\nAbra a fatura e clique em Cancelar.",
        isError: false,
      },
    ]);
  });

  it("offers no knowledge tool to an agent without bases", async () => {
    const { start, requests } = setup([text("hi")]);
    await start();
    expect(requests[0].tools.map((tool) => tool.name)).not.toContain("knowledge_search");
  });
});
