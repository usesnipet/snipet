import { Driver } from "#src/core/manifest/driver.js";

import { ollamaClient, ollamaOptionsSchema, toLlmError } from "./ollama.client.js";

import type { EmbeddingDriver, EmbeddingRequest, EmbeddingResponse } from "#src/core/llm/driver.js";
import type { OllamaOptions } from "./ollama.client.js";

/** Embeddings via Ollama's native /api/embed. */
export class OllamaEmbeddingDriver extends Driver(ollamaOptionsSchema) implements EmbeddingDriver<OllamaOptions> {
  readonly key = "ollama";

  async embed(
    { model, inputs, dimensions, signal }: EmbeddingRequest,
    options: OllamaOptions,
  ): Promise<EmbeddingResponse> {
    try {
      const response = await ollamaClient(options, signal).embed({
        model,
        input: inputs,
        dimensions,
        keep_alive: options.keepAlive,
        options: options.options,
      });
      return { vectors: response.embeddings, usage: { inputTokens: response.prompt_eval_count, outputTokens: 0 } };
    } catch (err) {
      throw toLlmError(err);
    }
  }
}
