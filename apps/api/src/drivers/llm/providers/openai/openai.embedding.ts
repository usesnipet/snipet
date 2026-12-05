import { Driver } from "#src/core/manifest/driver.js";

import { openAiClient, openAiOptionsSchema, toLlmError } from "./openai.client.js";

import type { EmbeddingDriver, EmbeddingRequest, EmbeddingResponse } from "#src/core/llm/driver.js";
import type { OpenAiOptions } from "./openai.client.js";

/** /v1/embeddings via the official SDK; most OpenAI-compatible services have it too. */
export class OpenAiEmbeddingDriver extends Driver(openAiOptionsSchema) implements EmbeddingDriver<OpenAiOptions> {
  readonly key = "openai";

  async embed(
    { model, inputs, dimensions, signal }: EmbeddingRequest,
    options: OpenAiOptions,
  ): Promise<EmbeddingResponse> {
    try {
      const response = await openAiClient(options).embeddings.create(
        { model, input: inputs, dimensions, encoding_format: "float" },
        { signal },
      );
      // The spec doesn't promise the order, but each item carries its input's index.
      const vectors = response.data.toSorted((a, b) => a.index - b.index).map((item) => item.embedding);
      const usage = response.usage && { inputTokens: response.usage.prompt_tokens, outputTokens: 0 };
      return { vectors, usage };
    } catch (err) {
      throw toLlmError(err);
    }
  }
}
