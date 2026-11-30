import { LLMError, LLMErrorCode } from "#src/core/llm/errors.js";
import { LLMCapability, LLMFinishReason, LLMMessagePartType, LLMRole } from "@snipet/shared/core";

import { geminiError, sseJson } from "./gemini.client.js";
import {
  fromGenerateResponse,
  normalized,
  toEmbedRequest,
  toGenerateRequest,
  toLlmModel,
  toStreamEvents,
} from "./gemini.mapper.js";

import type { LLMMessage } from "@snipet/shared/core";
import type { GeminiOptions } from "./gemini.client.js";
import type { GeminiResponse } from "./gemini.mapper.js";

const options = { baseUrl: "https://g.test/v1beta", apiKey: "k", headers: {} } as GeminiOptions;

const text = (value: string) => ({ type: LLMMessagePartType.TEXT as const, text: value });

const conversation: LLMMessage[] = [
  { role: LLMRole.SYSTEM, parts: [text("be brief")] },
  {
    role: LLMRole.USER,
    parts: [text("what is it?"), { type: LLMMessagePartType.IMAGE, source: "aGk=", mimeType: "image/png" }],
  },
  {
    role: LLMRole.ASSISTANT,
    parts: [
      { type: LLMMessagePartType.THINKING, text: "hmm" },
      { type: LLMMessagePartType.TOOL_CALL, id: "c1", name: "look", arguments: { q: "a" }, signature: "sig-1" },
      { type: LLMMessagePartType.TOOL_CALL, id: "gemini-local-x", name: "find", arguments: { q: "b" } },
    ],
  },
  { role: LLMRole.TOOL, parts: [{ type: LLMMessagePartType.TOOL_RESULT, toolCallId: "c1", content: "found" }] },
  {
    role: LLMRole.TOOL,
    parts: [{ type: LLMMessagePartType.TOOL_RESULT, toolCallId: "gemini-local-x", content: "boom", isError: true }],
  },
];

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

/** The items one at a time, like a network stream. */
async function* streamOf<T>(...items: T[]): AsyncGenerator<T> {
  for (const item of items) yield await Promise.resolve(item);
}

describe("toGenerateRequest", () => {
  it("maps the conversation: system apart, model turns, results merged into one user turn", () => {
    const body = toGenerateRequest(conversation, undefined, options);
    expect(body.systemInstruction).toEqual({ parts: [{ text: "be brief" }] });
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "what is it?" }, { inlineData: { mimeType: "image/png", data: "aGk=" } }] },
      {
        role: "model",
        parts: [
          { functionCall: { id: "c1", name: "look", args: { q: "a" } }, thoughtSignature: "sig-1" },
          // A made-up id isn't sent back: Gemini never saw it.
          { functionCall: { name: "find", args: { q: "b" } } },
        ],
      },
      {
        role: "user",
        parts: [
          { functionResponse: { id: "c1", name: "look", response: { output: "found" } } },
          { functionResponse: { name: "find", response: { error: "boom" } } },
        ],
      },
    ]);
    expect(body.generationConfig).toEqual({});
  });

  it("signs the first call of a turn that came from another provider", () => {
    const body = toGenerateRequest(
      [
        {
          role: LLMRole.ASSISTANT,
          parts: [{ type: LLMMessagePartType.TOOL_CALL, id: "o1", name: "look", arguments: {} }],
        },
      ],
      undefined,
      options,
    );
    expect(body.contents[0].parts[0].thoughtSignature).toBe("skip_thought_signature_validator");
  });

  it("declares tools with their full JSON Schema and sends only the settings given", () => {
    const tools = [
      { name: "look", description: "Looks", inputSchema: { type: "object", additionalProperties: false } },
    ];
    const body = toGenerateRequest([], tools, { ...options, temperature: 0.3, thinkingLevel: "low" });
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          { name: "look", description: "Looks", parametersJsonSchema: { type: "object", additionalProperties: false } },
        ],
      },
    ]);
    expect(body.generationConfig).toEqual({ temperature: 0.3, thinkingConfig: { thinkingLevel: "LOW" } });
  });
});

describe("fromGenerateResponse", () => {
  it("splits thoughts from the answer, keeps call ids and signatures, and counts thoughts as output", () => {
    const response = fromGenerateResponse({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              { text: "let me", thought: true },
              { text: "Sure. " },
              { text: "Looking." },
              { functionCall: { id: "c9", name: "look", args: { q: "x" } }, thoughtSignature: "sig" },
              { functionCall: { name: "find" } },
            ],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 4,
        thoughtsTokenCount: 6,
        cachedContentTokenCount: 2,
      },
    });
    const [thinking, answer, call, unnamed] = response.message.parts;
    expect(thinking).toEqual({ type: LLMMessagePartType.THINKING, text: "let me" });
    expect(answer).toEqual(text("Sure. Looking."));
    expect(call).toEqual({
      type: LLMMessagePartType.TOOL_CALL,
      id: "c9",
      name: "look",
      arguments: { q: "x" },
      signature: "sig",
    });
    expect(unnamed).toMatchObject({
      name: "find",
      arguments: {},
      id: expect.stringMatching(/^gemini-local-/) as unknown,
    });
    expect(response.finishReason).toBe(LLMFinishReason.TOOL_CALL);
    expect(response.usage).toEqual({ inputTokens: 10, outputTokens: 10, cachedInputTokens: 2 });
  });

  it("refuses a blocked prompt and a reply stopped for safety", () => {
    expect(() => fromGenerateResponse({ promptFeedback: { blockReason: "SAFETY" } })).toThrow(LLMError);
    expect(() => fromGenerateResponse({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] })).toThrow(
      "gemini stopped without a reply: SAFETY",
    );
    expect(
      fromGenerateResponse({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [text("cut")] } }] })
        .finishReason,
    ).toBe(LLMFinishReason.LENGTH);
  });
});

describe("toStreamEvents", () => {
  it("yields deltas and whole calls as they come, and the last usage at the end", async () => {
    const events = await collect(
      toStreamEvents(
        streamOf<GeminiResponse>(
          {
            candidates: [{ content: { parts: [{ text: "hmm", thought: true }] } }],
            usageMetadata: { promptTokenCount: 5 },
          },
          { candidates: [{ content: { parts: [{ text: "Hi" }] } }] },
          {
            candidates: [
              {
                finishReason: "STOP",
                content: { parts: [{ functionCall: { id: "c1", name: "look", args: {} }, thoughtSignature: "s" }] },
              },
            ],
            usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 },
          },
        ),
      ),
    );
    expect(events).toEqual([
      { event: "thinking_delta", data: { text: "hmm" } },
      { event: "text_delta", data: { text: "Hi" } },
      { event: "tool_call", data: { call: { id: "c1", name: "look", arguments: {}, signature: "s" } } },
      { event: "usage", data: { usage: { inputTokens: 5, outputTokens: 3 } } },
    ]);
  });

  it("throws before any event when the reply was refused, so the runner can fail over", async () => {
    await expect(
      collect(toStreamEvents(streamOf<GeminiResponse>({ promptFeedback: { blockReason: "OTHER" } }))),
    ).rejects.toThrow("gemini refused the prompt: OTHER");
  });
});

describe("sseJson", () => {
  it("parses events split across chunks and in CRLF framing, and throws a streamed error", async () => {
    const encode = (s: string) => new TextEncoder().encode(s);
    const body = streamOf(encode('data: {"a":'), encode('1}\r\n\r\ndata: {"a":2}\n\n'), encode('data: {"a":3}'));
    expect(await collect(sseJson(body))).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
    const failing = streamOf(
      encode('data: {"error":{"code":429,"message":"slow down","status":"RESOURCE_EXHAUSTED"}}\n\n'),
    );
    await expect(collect(sseJson(failing))).rejects.toMatchObject({ code: LLMErrorCode.RATE_LIMIT });
  });
});

describe("geminiError", () => {
  it("tells a bad key from a bad request, both 400s", () => {
    const badKey = { error: { code: 400, status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } };
    expect(geminiError(400, badKey).code).toBe(LLMErrorCode.AUTH);
    expect(geminiError(400, { error: { message: "bad field" } }).code).toBe(LLMErrorCode.BAD_REQUEST);
    expect(geminiError(503, {}).code).toBe(LLMErrorCode.UNAVAILABLE);
  });
});

describe("embeddings", () => {
  it("sends the purpose as a task type, or in the text for gemini-embedding-2, and the size when asked", () => {
    expect(toEmbedRequest("gemini-embedding-001", ["a"], 768, "query")).toEqual({
      requests: [
        {
          model: "models/gemini-embedding-001",
          content: { parts: [{ text: "a" }] },
          taskType: "RETRIEVAL_QUERY",
          outputDimensionality: 768,
        },
      ],
    });
    expect(toEmbedRequest("gemini-embedding-2", ["a"], undefined, "document").requests[0]).toEqual({
      model: "models/gemini-embedding-2",
      content: { parts: [{ text: "title: none | text: a" }] },
    });
  });

  it("normalizes vectors to length 1", () => {
    expect(normalized([3, 4])).toEqual([0.6, 0.8]);
    expect(normalized([0, 0])).toEqual([0, 0]);
  });
});

describe("toLlmModel", () => {
  it("gives Gemini chat models tools, Gemma none, and embedding models embedding", () => {
    const chat = toLlmModel({
      name: "models/gemini-2.5-flash",
      displayName: "Gemini 2.5 Flash",
      inputTokenLimit: 1_048_576,
      outputTokenLimit: 65_536,
      supportedGenerationMethods: ["generateContent", "countTokens"],
    });
    expect(chat).toEqual({
      key: "gemini-2.5-flash",
      name: "Gemini 2.5 Flash",
      description: "",
      capabilities: [LLMCapability.TEXT, LLMCapability.VISION, LLMCapability.TOOLS],
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
    });
    expect(
      toLlmModel({ name: "models/gemma-3-27b-it", supportedGenerationMethods: ["generateContent"] }).capabilities,
    ).toEqual([LLMCapability.TEXT, LLMCapability.VISION]);
    expect(
      toLlmModel({ name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] }).capabilities,
    ).toEqual([LLMCapability.EMBEDDING]);
    expect(
      toLlmModel({ name: "models/gemini-2.5-flash-preview-tts", supportedGenerationMethods: ["generateContent"] })
        .capabilities,
    ).toEqual([]);
  });
});
