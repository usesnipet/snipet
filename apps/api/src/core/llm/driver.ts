import type { BaseDriver } from "#src/core/manifest/driver.js";
import type { HealthCheckDriver } from "#src/core/manifest/health-check.js";
import type {
  LLMDecisionRequest,
  LLMDecisionResponse,
  LLMMessage,
  LLMModel,
  LLMResponse,
  LLMStreamEvent,
  LLMTool,
  LLMUsage,
} from "@snipet/shared/core";

export interface ModelDriver<Opts = unknown> extends BaseDriver<Opts> {
  listModels(options: Opts): Promise<LLMModel[]>;
}

export interface ChatRequest {
  model: string;
  messages: LLMMessage[];
  tools?: LLMTool[];
  signal?: AbortSignal;
}

export type ChatStreamEvent = Extract<
  LLMStreamEvent,
  { event: "text_delta" | "thinking_delta" | "tool_call" | "usage" }
>;

export interface ChatDriver<Opts = unknown> extends BaseDriver<Opts> {
  generate(req: ChatRequest, options: Opts): Promise<LLMResponse>;
  stream(req: ChatRequest, options: Opts): AsyncGenerator<ChatStreamEvent>;
}

export interface DecisionRequest extends LLMDecisionRequest {
  model: string;
  signal?: AbortSignal;
}

export interface DecisionDriver<Opts = unknown> extends BaseDriver<Opts> {
  decide(req: DecisionRequest, options: Opts): Promise<LLMDecisionResponse>;
}

/**
 * What the vectors are for: stored documents, or the queries that search
 * them. Models trained for it (Gemini's task types) embed each differently;
 * others ignore it.
 */
export type EmbeddingPurpose = "document" | "query";

export interface EmbeddingRequest {
  model: string;
  inputs: string[];
  /** A smaller vector size, for models trained for it (Matryoshka); the model's own size when unset. */
  dimensions?: number;
  purpose?: EmbeddingPurpose;
  signal?: AbortSignal;
}

export interface EmbeddingResponse {
  /** One per input, in the inputs' order. */
  vectors: number[][];
  /** Absent when the provider doesn't report it. */
  usage?: LLMUsage;
}

export interface EmbeddingDriver<Opts = unknown> extends BaseDriver<Opts> {
  embed(req: EmbeddingRequest, options: Opts): Promise<EmbeddingResponse>;
}

/** Driver per capability, keyed by the manifest field that names it. */
export type LLMDrivers = {
  models: ModelDriver;
  chat: ChatDriver;
  decision: DecisionDriver;
  embedding: EmbeddingDriver;
  healthCheck: HealthCheckDriver;
};
