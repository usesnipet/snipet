import { Driver } from "#src/core/manifest/driver.js";

import { geminiFetch, geminiOptionsSchema, inlineImages, sseJson } from "./gemini.client.js";
import { fromGenerateResponse, toGenerateRequest, toStreamEvents } from "./gemini.mapper.js";

import type { LLMResponse } from "@snipet/shared/core";
import type { ChatDriver, ChatRequest, ChatStreamEvent } from "#src/core/llm/driver.js";
import type { GeminiOptions } from "./gemini.client.js";
import type { GeminiResponse } from "./gemini.mapper.js";

/** Chat via Gemini's native generateContent and streamGenerateContent. */
export class GeminiChatDriver extends Driver(geminiOptionsSchema) implements ChatDriver<GeminiOptions> {
  readonly key = "gemini";

  async generate(req: ChatRequest, options: GeminiOptions): Promise<LLMResponse> {
    const response = await geminiFetch(options, `models/${req.model}:generateContent`, {
      body: await body(req, options),
      signal: req.signal,
    });
    return fromGenerateResponse((await response.json()) as GeminiResponse);
  }

  async *stream(req: ChatRequest, options: GeminiOptions): AsyncGenerator<ChatStreamEvent> {
    const response = await geminiFetch(options, `models/${req.model}:streamGenerateContent?alt=sse`, {
      body: await body(req, options),
      signal: req.signal,
    });
    yield* toStreamEvents(sseJson(response.body!) as AsyncIterable<GeminiResponse>);
  }
}

async function body(req: ChatRequest, options: GeminiOptions) {
  return toGenerateRequest(await inlineImages(req.messages, req.signal), req.tools, options);
}
