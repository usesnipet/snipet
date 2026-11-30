import { LLMError, LLMErrorCode } from "#src/core/llm/errors.js";
import { randomUUID } from "node:crypto";

import { LLMCapability, LLMFinishReason, LLMMessagePartType, LLMRole, LLMStreamEventType } from "@snipet/shared/core";

import type { LLMMessage, LLMMessagePart, LLMModel, LLMResponse, LLMTool, LLMUsage } from "@snipet/shared/core";
import type { ChatStreamEvent, EmbeddingPurpose } from "#src/core/llm/driver.js";
import type { GeminiOptions } from "./gemini.client.js";

// Pure mapping between our message model and the Gemini API (generateContent, embeddings, models).

export interface GeminiPart {
  text?: string;
  /** A thought summary rather than the answer. */
  thought?: boolean;
  /** Opaque state of the model's reasoning, to send back on the part it came on. */
  thoughtSignature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface GeminiUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  toolUsePromptTokenCount?: number;
  cachedContentTokenCount?: number;
}

export interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: GeminiUsage;
}

export interface GeminiModel {
  name: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
}

/** Ids we make up for calls Gemini sent without one; never sent back, since Gemini doesn't know them. */
const LOCAL_ID_PREFIX = "gemini-local-";

/**
 * The signature Gemini accepts on a call it didn't make (one from another
 * provider after a failover), so Gemini 3 doesn't refuse the history.
 */
// ponytail: value from Google's thought-signature docs, unverified against the live API; check if Gemini 3 400s on such a history.
const SKIP_SIGNATURE = "skip_thought_signature_validator";

/** The finish reasons of a reply that ended normally; any other with nothing said is a refusal. */
const NORMAL_FINISH = new Set(["STOP", "MAX_TOKENS", "FINISH_REASON_UNSPECIFIED"]);

/** The generateContent body for a chat request. */
export function toGenerateRequest(
  messages: LLMMessage[],
  tools: LLMTool[] | undefined,
  { temperature, thinkingLevel, thinkingBudget, includeThoughts }: GeminiOptions,
) {
  const system = messages
    .filter((m) => m.role === LLMRole.SYSTEM)
    .flatMap((m) => m.parts.flatMap((p) => (p.type === LLMMessagePartType.TEXT ? [p.text] : [])))
    .join("\n\n");
  const thinking = { thinkingLevel: thinkingLevel?.toUpperCase(), thinkingBudget, includeThoughts };
  const hasThinking = Object.values(thinking).some((v) => v !== undefined);
  return {
    contents: toContents(messages),
    ...(system && { systemInstruction: { parts: [{ text: system }] } }),
    ...(tools?.length && {
      tools: [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            // Full JSON Schema; `parameters` only takes Google's OpenAPI subset.
            parametersJsonSchema: t.inputSchema,
          })),
        },
      ],
    }),
    generationConfig: {
      ...(temperature !== undefined && { temperature }),
      ...(hasThinking && { thinkingConfig: thinking }),
    },
  };
}

/**
 * The conversation as Gemini contents: assistant turns are "model", tool
 * results go back as functionResponse parts of a "user" turn, and turns of
 * the same role in a row are merged (parallel results share one turn).
 */
export function toContents(messages: LLMMessage[]): GeminiContent[] {
  // functionResponse names the function; our results only carry the call id.
  const names = new Map<string, string>();
  const contents: GeminiContent[] = [];
  const push = (role: GeminiContent["role"], parts: GeminiPart[]) => {
    if (!parts.length) return;
    const last = contents.at(-1);
    if (last?.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  for (const message of messages) {
    switch (message.role) {
      case LLMRole.SYSTEM:
        break;
      case LLMRole.USER:
        push("user", message.parts.flatMap(userPart));
        break;
      case LLMRole.ASSISTANT: {
        const parts = message.parts.flatMap((part): GeminiPart[] => {
          if (part.type === LLMMessagePartType.TEXT) return part.text ? [{ text: part.text }] : [];
          if (part.type !== LLMMessagePartType.TOOL_CALL) return [];
          names.set(part.id, part.name);
          return [
            {
              functionCall: {
                ...remoteId(part.id),
                name: part.name,
                args: (part.arguments ?? {}) as Record<string, unknown>,
              },
              ...(part.signature && { thoughtSignature: part.signature }),
            },
          ];
        });
        // Gemini 3 wants a signature on the first call of a turn; a call from another provider has none.
        const firstCall = parts.find((part) => part.functionCall);
        if (firstCall && !parts.some((part) => part.thoughtSignature)) firstCall.thoughtSignature = SKIP_SIGNATURE;
        push("model", parts);
        break;
      }
      case LLMRole.TOOL:
        push(
          "user",
          message.parts.flatMap((part): GeminiPart[] =>
            part.type === LLMMessagePartType.TOOL_RESULT
              ? [
                  {
                    functionResponse: {
                      ...remoteId(part.toolCallId),
                      name: names.get(part.toolCallId) ?? "",
                      response: part.isError ? { error: part.content } : { output: part.content },
                    },
                  },
                ]
              : [],
          ),
        );
        break;
    }
  }
  return contents;
}

/** Images must already be bare base64 (see inlineImages). */
function userPart(part: LLMMessagePart): GeminiPart[] {
  if (part.type === LLMMessagePartType.TEXT) return part.text ? [{ text: part.text }] : [];
  if (part.type === LLMMessagePartType.IMAGE) return [{ inlineData: { mimeType: part.mimeType, data: part.source } }];
  return [];
}

function remoteId(id: string): { id?: string } {
  return id.startsWith(LOCAL_ID_PREFIX) ? {} : { id };
}

/** A generateContent response as ours: thinking, then text, then the tool calls, like the runner assembles a stream. */
export function fromGenerateResponse(response: GeminiResponse): LLMResponse {
  const candidate = firstCandidate(response);
  const geminiParts = candidate.content?.parts ?? [];
  const thinking = geminiParts.flatMap((p) => (p.thought && p.text ? [p.text] : [])).join("");
  const text = geminiParts.flatMap((p) => (!p.thought && p.text ? [p.text] : [])).join("");
  const calls = geminiParts.flatMap((p) => (p.functionCall ? [toToolCallPart(p)] : []));
  const parts: LLMMessagePart[] = [];
  if (thinking) parts.push({ type: LLMMessagePartType.THINKING, text: thinking });
  if (text) parts.push({ type: LLMMessagePartType.TEXT, text });
  parts.push(...calls);
  if (!parts.length) refusal(candidate.finishReason);
  return {
    message: { role: LLMRole.ASSISTANT, parts },
    finishReason: finishReason(candidate.finishReason, calls.length > 0),
    usage: toUsage(response.usageMetadata),
  };
}

/**
 * The streamed chunks as our events. Gemini sends each call whole, and the
 * running usage on every chunk, so the last one is reported at the end.
 */
export async function* toStreamEvents(chunks: AsyncIterable<GeminiResponse>): AsyncGenerator<ChatStreamEvent> {
  let usage: GeminiUsage | undefined;
  let saidSomething = false;
  let lastFinish: string | undefined;
  for await (const chunk of chunks) {
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
    if (!chunk.candidates?.length) {
      if (chunk.promptFeedback?.blockReason) firstCandidate(chunk);
      continue;
    }
    const [candidate] = chunk.candidates;
    lastFinish = candidate.finishReason ?? lastFinish;
    // ponytail: a signature on a text part (Gemini 3's last chunk) is dropped; only calls need it back.
    for (const part of candidate.content?.parts ?? []) {
      if (part.functionCall) {
        const { id, name, arguments: args, signature } = toToolCallPart(part);
        yield { event: LLMStreamEventType.TOOL_CALL, data: { call: { id, name, arguments: args, signature } } };
        saidSomething = true;
      } else if (part.text) {
        const event = part.thought ? LLMStreamEventType.THINKING_DELTA : LLMStreamEventType.TEXT_DELTA;
        yield { event, data: { text: part.text } };
        saidSomething = true;
      }
    }
  }
  if (!saidSomething) refusal(lastFinish);
  yield { event: LLMStreamEventType.USAGE, data: { usage: toUsage(usage) } };
}

function firstCandidate(response: GeminiResponse) {
  const candidate = response.candidates?.[0];
  if (candidate) return candidate;
  const reason = response.promptFeedback?.blockReason ?? "no candidates";
  throw new LLMError(LLMErrorCode.BAD_REQUEST, `gemini refused the prompt: ${reason}`);
}

/** A reply with nothing in it: fine after a normal stop, a refusal (SAFETY, RECITATION, ...) otherwise. */
function refusal(reason: string | undefined): void {
  if (reason && !NORMAL_FINISH.has(reason)) {
    throw new LLMError(LLMErrorCode.BAD_REQUEST, `gemini stopped without a reply: ${reason}`);
  }
}

function toToolCallPart(part: GeminiPart): Extract<LLMMessagePart, { type: LLMMessagePartType.TOOL_CALL }> {
  const call = part.functionCall!;
  return {
    type: LLMMessagePartType.TOOL_CALL,
    id: call.id || `${LOCAL_ID_PREFIX}${randomUUID()}`,
    name: call.name,
    arguments: call.args ?? {},
    ...(part.thoughtSignature && { signature: part.thoughtSignature }),
  };
}

function finishReason(reason: string | undefined, hasToolCalls: boolean): LLMFinishReason {
  if (hasToolCalls) return LLMFinishReason.TOOL_CALL;
  return reason === "MAX_TOKENS" ? LLMFinishReason.LENGTH : LLMFinishReason.STOP;
}

/** Thoughts are billed as output; tool-use prompt tokens as input. */
export function toUsage(usage: GeminiUsage | undefined): LLMUsage {
  return {
    inputTokens: (usage?.promptTokenCount ?? 0) + (usage?.toolUsePromptTokenCount ?? 0),
    outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
    ...(usage?.cachedContentTokenCount !== undefined && { cachedInputTokens: usage.cachedContentTokenCount }),
  };
}

/**
 * The batchEmbedContents body. gemini-embedding-2 takes no taskType: the
 * purpose goes in the text, in the format Google documents for it.
 */
export function toEmbedRequest(model: string, inputs: string[], dimensions?: number, purpose?: EmbeddingPurpose) {
  const inText = model.startsWith("gemini-embedding-2");
  return {
    requests: inputs.map((text) => ({
      model: `models/${model}`,
      content: { parts: [{ text: inText && purpose ? purposePrefix(purpose, text) : text }] },
      ...(!inText && purpose && { taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" }),
      ...(dimensions !== undefined && { outputDimensionality: dimensions }),
    })),
  };
}

function purposePrefix(purpose: EmbeddingPurpose, text: string): string {
  return purpose === "query" ? `task: search result | query: ${text}` : `title: none | text: ${text}`;
}

/** Scaled to length 1: gemini-embedding-001 only normalizes its full 3072-dimension vectors. */
export function normalized(vector: number[]): number[] {
  const length = Math.hypot(...vector);
  return length ? vector.map((value) => value / length) : vector;
}

/**
 * A listed model as ours. Tools go to Gemini models only (Gemma can't call
 * functions); speech, image, audio and live models aren't chat models here.
 */
export function toLlmModel(model: GeminiModel): LLMModel {
  const key = model.name.replace(/^models\//, "");
  const methods = new Set(model.supportedGenerationMethods ?? []);
  const capabilities: LLMCapability[] = [];
  if (methods.has("generateContent") && !/tts|image|audio|live|robotics|aqa|computer-use/.test(key)) {
    capabilities.push(LLMCapability.TEXT, LLMCapability.VISION);
    if (key.startsWith("gemini-")) capabilities.push(LLMCapability.TOOLS);
  }
  if (methods.has("embedContent") || methods.has("batchEmbedContents")) capabilities.push(LLMCapability.EMBEDDING);
  return {
    key,
    name: model.displayName ?? key,
    description: model.description ?? "",
    capabilities,
    contextWindow: model.inputTokenLimit ?? 0,
    maxOutputTokens: model.outputTokenLimit,
  };
}
