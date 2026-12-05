import { LLMError, LLMErrorCode, llmErrorFromStatus, llmProviderError } from "#src/core/llm/errors.js";
import { safeFetch } from "#src/infra/http/safe-fetch.js";
import { LLMMessagePartType } from "@snipet/shared/core";
import z from "zod";

import type { LLMMessage } from "@snipet/shared/core";

/** Unset `{{ connection.x }}` placeholders render as "", which means "not set". */
const unset = (v: unknown) => (v === "" ? undefined : v);

/** Largest image sent inline; Gemini refuses requests past 20 MB. */
const MAX_INLINE_IMAGE_BYTES = 15 * 1024 * 1024;

/**
 * Options shared by the gemini drivers. The thinking ones are sent only when
 * set: models without thinking refuse a thinkingConfig, and thinkingLevel
 * (Gemini 3) and thinkingBudget (Gemini 2.5) each only work on their family.
 */
export const geminiOptionsSchema = z.strictObject({
  baseUrl: z.url(), // API root, e.g. https://generativelanguage.googleapis.com/v1beta
  apiKey: z.string().min(1),
  headers: z.record(z.string(), z.string()).default({}),
  temperature: z.preprocess(unset, z.number().optional()),
  thinkingLevel: z.preprocess(unset, z.enum(["minimal", "low", "medium", "high"]).optional()),
  thinkingBudget: z.preprocess(unset, z.number().int().optional()),
  includeThoughts: z.preprocess(unset, z.boolean().optional()),
});
export type GeminiOptions = z.infer<typeof geminiOptionsSchema>;

/** Google's error body: `{ error: { code, message, status, details } }`. */
interface GeminiErrorBody {
  error?: { code?: number; message?: string; status?: string; details?: { reason?: string }[] };
}

/**
 * Calls the API: a GET without `body`, else a POST of it as JSON. Throws an
 * LLMError for an error status or an unreachable server; an abort goes
 * through as is.
 */
export async function geminiFetch(
  { baseUrl, apiKey, headers }: GeminiOptions,
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await safeFetch(`${baseUrl.replace(/\/+$/, "")}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    throw toLlmError(err);
  }
  if (!response.ok) throw geminiError(response.status, await response.json().catch(() => ({})));
  return response;
}

/** An error status as an LLMError; a bad key comes as 400 INVALID_ARGUMENT, so it is told by its reason. */
export function geminiError(status: number, body: unknown): LLMError {
  const { error } = (body ?? {}) as GeminiErrorBody;
  const cause = new Error(`gemini ${status} ${error?.status ?? ""}: ${error?.message ?? "no message"}`);
  if (error?.details?.some((detail) => detail.reason === "API_KEY_INVALID")) {
    return llmProviderError(LLMErrorCode.AUTH, cause);
  }
  return llmErrorFromStatus(status, cause);
}

/** Network failures as UNAVAILABLE, matched by name: fetch's errors may come from another realm. */
export function toLlmError(err: unknown): unknown {
  if (err instanceof LLMError || typeof err !== "object" || err === null) return err;
  const { name } = err as Error;
  if (name === "TypeError" || name === "TimeoutError" || name === "BlockedAddressError") {
    return llmProviderError(LLMErrorCode.UNAVAILABLE, err);
  }
  return err;
}

/**
 * The JSON of each server-sent event (`alt=sse`), as it arrives. An error the
 * server sends mid-stream is thrown.
 */
export async function* sseJson(body: AsyncIterable<Uint8Array>): AsyncGenerator<unknown> {
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (event: string) => {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) return undefined;
    const json = JSON.parse(data) as GeminiErrorBody;
    if (json.error) throw geminiError(json.error.code ?? 500, json);
    return json;
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    for (let end = buffer.search(/\r?\n\r?\n/); end !== -1; end = buffer.search(/\r?\n\r?\n/)) {
      const json = parse(buffer.slice(0, end));
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, "");
      if (json !== undefined) yield json;
    }
  }
  const json = parse(buffer + decoder.decode());
  if (json !== undefined) yield json;
}

/**
 * The messages with every image as bare base64: Gemini takes images inline
 * (or as uploaded files), not by URL, so URLs are downloaded first.
 */
export async function inlineImages(messages: LLMMessage[], signal?: AbortSignal): Promise<LLMMessage[]> {
  return Promise.all(
    messages.map(async (message) => ({
      ...message,
      parts: await Promise.all(
        message.parts.map(async (part) =>
          part.type === LLMMessagePartType.IMAGE ? { ...part, source: await base64Of(part.source, signal) } : part,
        ),
      ),
    })),
  );
}

async function base64Of(source: string, signal?: AbortSignal): Promise<string> {
  const trimmed = source.trim();
  if (!/^https?:/.test(trimmed)) return trimmed.replace(/^data:[^,]*,/, "");
  const response = await safeFetch(trimmed, { signal }).catch((err: unknown) => {
    throw new LLMError(LLMErrorCode.BAD_REQUEST, "gemini: the image couldn't be downloaded", { cause: err });
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!response.ok || bytes.length > MAX_INLINE_IMAGE_BYTES) {
    throw new LLMError(LLMErrorCode.BAD_REQUEST, `gemini: the image at its URL is unreachable or over 15 MB`);
  }
  return bytes.toString("base64");
}
