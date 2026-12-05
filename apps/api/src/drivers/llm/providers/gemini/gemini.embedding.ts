import { Driver } from "#src/core/manifest/driver.js";

import { geminiFetch, geminiOptionsSchema } from "./gemini.client.js";
import { normalized, toEmbedRequest } from "./gemini.mapper.js";

import type { EmbeddingDriver, EmbeddingRequest, EmbeddingResponse } from "#src/core/llm/driver.js";
import type { GeminiOptions } from "./gemini.client.js";

/** Inputs per batchEmbedContents call: Google caps a batch at 100 requests. */
const BATCH = 100;

/**
 * Embeddings via Gemini's batchEmbedContents, with the purpose as its task
 * type (or text prefix, for gemini-embedding-2). The free tier covers
 * gemini-embedding-001, within its rate limits.
 */
export class GeminiEmbeddingDriver extends Driver(geminiOptionsSchema) implements EmbeddingDriver<GeminiOptions> {
  readonly key = "gemini";

  async embed(
    { model, inputs, dimensions, purpose, signal }: EmbeddingRequest,
    options: GeminiOptions,
  ): Promise<EmbeddingResponse> {
    const vectors: number[][] = [];
    for (let start = 0; start < inputs.length; start += BATCH) {
      const response = await geminiFetch(options, `models/${model}:batchEmbedContents`, {
        body: toEmbedRequest(model, inputs.slice(start, start + BATCH), dimensions, purpose),
        signal,
      });
      const { embeddings = [] } = (await response.json()) as { embeddings?: { values: number[] }[] };
      vectors.push(...embeddings.map(({ values }) => normalized(values)));
    }
    // The batch endpoint reports no token counts.
    return { vectors };
  }
}
