import { Driver } from "#src/core/manifest/driver.js";
import { LLMCapability } from "@snipet/shared/core";

import { ollamaClient, ollamaOptionsSchema, toLlmError } from "./ollama.client.js";

import type { LLMModel } from "@snipet/shared/core";

import type { ModelDriver } from "#src/core/llm/driver.js";
import type { OllamaOptions } from "./ollama.client.js";

export interface OllamaShow {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
}

const CAPABILITIES: Record<string, LLMCapability> = {
  completion: LLMCapability.TEXT,
  tools: LLMCapability.TOOLS,
  vision: LLMCapability.VISION,
  embedding: LLMCapability.EMBEDDING,
  decision: LLMCapability.DECISION,
};

export function toLlmModel(name: string, show: OllamaShow): LLMModel {
  const contextLength = Object.entries(show.model_info ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1];
  return {
    key: name,
    name,
    description: "",
    capabilities: (show.capabilities ?? []).flatMap((c) => CAPABILITIES[c] ?? []),
    contextWindow: typeof contextLength === "number" ? contextLength : 0,
  };
}

/**
 * Lists models through Ollama's native api, which unlike /v1/models reports
 * capabilities and context length.
 */
export class OllamaModelDriver extends Driver(ollamaOptionsSchema) implements ModelDriver<OllamaOptions> {
  readonly key = "ollama";

  async listModels(options: OllamaOptions): Promise<LLMModel[]> {
    try {
      const client = ollamaClient(options, AbortSignal.timeout(10_000));
      const { models } = await client.list();
      return await Promise.all(
        models.map(async (m) => {
          // The SDK types model_info as a Map, but it arrives as plain JSON.
          const show = (await client.show({ model: m.name })) as unknown as OllamaShow;
          return toLlmModel(m.name, show);
        }),
      );
    } catch (err) {
      throw toLlmError(err);
    }
  }
}
