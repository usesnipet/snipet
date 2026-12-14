import { LLMDriverRegistry, LLMManifestRegistry } from "#src/core/llm/llm.registry.js";
import { LLMRunner } from "#src/core/llm/llm.runner.js";
import { HttpHealthCheckDriver } from "#src/drivers/shared/http.health.js";
import { env } from "#src/env.js";
import { loadManifests } from "#src/infra/manifest/load-manifest.js";
import { Logger, Module } from "@nestjs/common";
import { llmManifestSchema } from "@snipet/shared/core";
import { resolve } from "node:path";

import { GeminiChatDriver } from "./providers/gemini/gemini.chat.js";
import { GeminiEmbeddingDriver } from "./providers/gemini/gemini.embedding.js";
import { GeminiModelDriver } from "./providers/gemini/gemini.model.js";
import { OllamaChatDriver } from "./providers/ollama/ollama.chat.js";
import { OllamaEmbeddingDriver } from "./providers/ollama/ollama.embedding.js";
import { OllamaModelDriver } from "./providers/ollama/ollama.model.js";
import { OpenAiChatDriver } from "./providers/openai/openai.chat.js";
import { OpenAiEmbeddingDriver } from "./providers/openai/openai.embedding.js";
import { OpenAiModelDriver } from "./providers/openai/openai.model.js";
import { StaticModelDriver } from "./providers/static/static.model.js";
import { TypeSafeDecisionDriver } from "./providers/typesafe/typesafe.decision.js";

@Module({
  providers: [
    {
      provide: LLMDriverRegistry,
      useFactory: () =>
        new LLMDriverRegistry({
          chat: [new OpenAiChatDriver(), new OllamaChatDriver(), new GeminiChatDriver()],
          decision: [new TypeSafeDecisionDriver()],
          embedding: [new OpenAiEmbeddingDriver(), new OllamaEmbeddingDriver(), new GeminiEmbeddingDriver()],
          models: [new StaticModelDriver(), new OpenAiModelDriver(), new OllamaModelDriver(), new GeminiModelDriver()],
          healthCheck: [new HttpHealthCheckDriver()],
        }),
    },
    {
      provide: LLMManifestRegistry,
      useFactory: async (drivers: LLMDriverRegistry) => {
        const registry = new LLMManifestRegistry(
          "llm",
          loadManifests([env.LLMS_DIR, resolve(import.meta.dirname, "./manifests")]),
          llmManifestSchema,
          drivers,
          new Logger("LLMManifestRegistry"),
        );
        await registry.init();
        return registry;
      },
      inject: [LLMDriverRegistry],
    },
    {
      provide: LLMRunner,
      useFactory: (llms: LLMManifestRegistry, drivers: LLMDriverRegistry) =>
        new LLMRunner(llms, drivers, new Logger("LLMRunner")),
      inject: [LLMManifestRegistry, LLMDriverRegistry],
    },
  ],
  exports: [LLMDriverRegistry, LLMManifestRegistry, LLMRunner],
})
export class LLMDriversModule {}
