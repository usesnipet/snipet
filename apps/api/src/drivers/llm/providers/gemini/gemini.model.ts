import { Driver } from "#src/core/manifest/driver.js";

import { geminiFetch, geminiOptionsSchema } from "./gemini.client.js";
import { toLlmModel } from "./gemini.mapper.js";

import type { LLMModel } from "@snipet/shared/core";
import type { ModelDriver } from "#src/core/llm/driver.js";
import type { GeminiOptions } from "./gemini.client.js";
import type { GeminiModel } from "./gemini.mapper.js";

/** Lists models through models.list, page by page; ones that can't chat or embed are left out. */
export class GeminiModelDriver extends Driver(geminiOptionsSchema) implements ModelDriver<GeminiOptions> {
  readonly key = "gemini";

  async listModels(options: GeminiOptions): Promise<LLMModel[]> {
    const signal = AbortSignal.timeout(10_000);
    const models: GeminiModel[] = [];
    let pageToken: string | undefined;
    do {
      const query = `pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
      const response = await geminiFetch(options, `models?${query}`, { signal });
      const page = (await response.json()) as { models?: GeminiModel[]; nextPageToken?: string };
      models.push(...(page.models ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return models.map(toLlmModel).filter((model) => model.capabilities.length > 0);
  }
}
