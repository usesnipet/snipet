import { LLMErrorCode, llmErrorFromStatus, llmProviderError } from "#src/core/llm/errors.js";
import { Driver } from "#src/core/manifest/driver.js";
import { safeFetch } from "#src/infra/http/safe-fetch.js";
import { llmDecisionAnswerSchema } from "@snipet/shared/core";
import z from "zod";

import type { DecisionDriver, DecisionRequest } from "#src/core/llm/driver.js";
import type { LLMDecisionResponse } from "@snipet/shared/core";

const optionsSchema = z.strictObject({
  /** The full System One endpoint, e.g. https://api.typesafe.ai/v1/systemone. */
  url: z.url({ protocol: /^https?$/ }),
  headers: z.record(z.string(), z.string()).default({}),
});
type TypeSafeDecisionOptions = z.infer<typeof optionsSchema>;

/** The wire response; usage details are OpenRouter's extra. */
const systemOneResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), llmDecisionAnswerSchema),
  usage: z.object({
    input_tokens: z.number(),
    output_tokens: z.number(),
    input_tokens_details: z.object({ cached_tokens: z.number().optional() }).optional(),
  }),
});

/**
 * Decisions through TypeSafe's System One API (POST /v1/systemone), which
 * Ollama, OpenRouter, Laya and LiteLLM serve with the same shape.
 */
export class TypeSafeDecisionDriver extends Driver(optionsSchema) implements DecisionDriver<TypeSafeDecisionOptions> {
  readonly key = "typesafe";

  async decide(
    { model, state, questions, assets, signal }: DecisionRequest,
    { url, headers }: TypeSafeDecisionOptions,
  ): Promise<LLMDecisionResponse> {
    let response: Response;
    try {
      response = await safeFetch(url, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ model, state, questions, assets }),
        signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      throw llmProviderError(LLMErrorCode.UNAVAILABLE, err);
    }
    if (!response.ok) {
      throw llmErrorFromStatus(response.status, new Error(`HTTP ${response.status}: ${await response.text()}`));
    }

    const parsed = systemOneResponseSchema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw llmProviderError(LLMErrorCode.UNAVAILABLE, parsed.error);
    const { usage, ...rest } = parsed.data;
    return {
      ...rest,
      usage: {
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cachedInputTokens: usage.input_tokens_details?.cached_tokens,
      },
    };
  }
}
