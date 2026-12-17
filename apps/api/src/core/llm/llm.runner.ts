import {
  LLMDecisionRequest,
  LLMDecisionResponse,
  LLMMessage,
  LLMMessagePart,
  LLMMessagePartType,
  LLMResponse,
  LLMRole,
  LLMStreamEvent,
  LLMStreamEventType,
  LLMTarget,
  LLMTool,
} from "@snipet/shared/core";

import { FailoverError, LLMError, LLMErrorCode } from "./errors.js";
import { LLMDriverRegistry, LLMManifestRegistry } from "./llm.registry.js";

import type { Logger } from "../logger.js";
import type { ChatRequest, EmbeddingPurpose, EmbeddingResponse } from "./driver.js";

export interface RunInput {
  targets: LLMTarget[];
  messages: LLMMessage[];
  tools?: LLMTool[];
  signal?: AbortSignal;
}

export interface DecideInput extends LLMDecisionRequest {
  targets: LLMTarget[];
  signal?: AbortSignal;
}

export interface EmbedInput {
  /** A single target: another model's vectors wouldn't match the ones already stored. */
  target: LLMTarget;
  inputs: string[];
  dimensions?: number;
  purpose?: EmbeddingPurpose;
  signal?: AbortSignal;
}

/** Longest provider error message logged per failed attempt. */
const MAX_LOGGED_CAUSE = 500;

/** Inputs per embedding call; providers cap a request's inputs (OpenAI at 2048) and its size. */
const EMBED_BATCH = 32;

/**
 * Runs a conversation or a decision against an ordered list of targets,
 * failing over to the next one on any LLMError.
 */
export class LLMRunner {
  constructor(
    private readonly llmManifestsRegistry: LLMManifestRegistry,
    private readonly llmDriversRegistry: LLMDriverRegistry,
    /** Gets each failed attempt with the provider's own error, which callers only see as a generic message. */
    private readonly logger?: Logger,
  ) {}

  generate({ targets, messages, tools, signal }: RunInput): Promise<LLMResponse> {
    return this.failover(targets, signal, (target) => {
      const { driver, options } = this.resolve(target, "chat");
      return driver.generate({ model: target.model, messages, tools, signal }, options);
    });
  }

  /** Asks the targets' decision models the questions, failing over like generate. */
  decide({ targets, signal, ...decision }: DecideInput): Promise<LLMDecisionResponse> {
    return this.failover(targets, signal, (target) => {
      const { driver, options } = this.resolve(target, "decision");
      return driver.decide({ ...decision, model: target.model, signal }, options);
    });
  }

  /** Embeds the inputs in batches, without failover; the vectors come back in the inputs' order. */
  async embed({ target, inputs, dimensions, purpose, signal }: EmbedInput): Promise<EmbeddingResponse> {
    const { driver, options } = this.resolve(target, "embedding");
    const vectors: number[][] = [];
    let inputTokens: number | undefined;
    for (let start = 0; start < inputs.length; start += EMBED_BATCH) {
      signal?.throwIfAborted();
      const batch = inputs.slice(start, start + EMBED_BATCH);
      const response = await driver.embed({ model: target.model, inputs: batch, dimensions, purpose, signal }, options);
      if (response.vectors.length !== batch.length) {
        throw new LLMError(
          LLMErrorCode.BAD_REQUEST,
          `expected ${batch.length} embeddings, got ${response.vectors.length}`,
        );
      }
      vectors.push(...response.vectors);
      if (response.usage) inputTokens = (inputTokens ?? 0) + response.usage.inputTokens;
    }
    return { vectors, usage: inputTokens === undefined ? undefined : { inputTokens, outputTokens: 0 } };
  }

  /** Runs `attempt` per target until one succeeds; only an LLMError moves on to the next. */
  private async failover<T>(
    targets: LLMTarget[],
    signal: AbortSignal | undefined,
    attempt: (target: LLMTarget) => Promise<T>,
  ): Promise<T> {
    if (targets.length === 0) throw new LLMError(LLMErrorCode.BAD_REQUEST, "no targets");
    const attempts: FailoverError["attempts"] = [];
    for (const target of targets) {
      signal?.throwIfAborted();
      try {
        return await attempt(target);
      } catch (error) {
        if (!(error instanceof LLMError)) throw error;
        this.logAttempt(target, error);
        attempts.push({ model: target.model, error });
      }
    }
    throw new FailoverError(attempts);
  }

  /**
   * Logs a failed target with its provider's error: the `cause` that the
   * client-safe message hides. Only its message, cut short: the whole error
   * may hold the request, with its credentials.
   */
  private logAttempt(target: LLMTarget, error: LLMError): void {
    const { cause } = error;
    const causeText =
      cause instanceof Error ? cause.message : typeof cause === "string" ? cause : JSON.stringify(cause);
    const detail = cause === undefined ? "" : `: ${causeText.slice(0, MAX_LOGGED_CAUSE)}`;
    const connection = target.status === "success" ? ` on connection ${target.connectionId}` : "";
    this.logger?.warn(`llm ${target.model}${connection} failed (${error.message})${detail}`);
  }

  /**
   * Yields llm_skipped per target skipped, llm_started once one is chosen,
   * its events, then the assembled message. Failover only happens before a
   * target's first event; after that errors propagate.
   */
  async *stream({ targets, messages, tools, signal }: RunInput): AsyncGenerator<LLMStreamEvent> {
    if (targets.length === 0) throw new LLMError(LLMErrorCode.BAD_REQUEST, "no targets");
    const attempts: FailoverError["attempts"] = [];
    for (const target of targets) {
      signal?.throwIfAborted();
      let iterator: AsyncIterator<LLMStreamEvent>;
      let first: IteratorResult<LLMStreamEvent>;
      let connectionId: string;
      try {
        const { driver, options, ...resolved } = this.resolve(target, "chat");
        connectionId = resolved.connectionId;
        const request: ChatRequest = { model: target.model, messages, tools, signal };
        iterator = driver.stream(request, options)[Symbol.asyncIterator]();
        first = await iterator.next();
      } catch (error) {
        const { model } = target;
        if (!(error instanceof LLMError)) throw error;
        this.logAttempt(target, error);
        attempts.push({ model, error });
        yield { event: LLMStreamEventType.LLM_SKIPPED, data: { model, error: error.message } };
        continue;
      }

      yield { event: LLMStreamEventType.LLM_STARTED, data: { model: target.model, connectionId } };
      let text = "";
      let thinking = "";
      const toolCalls: LLMMessagePart[] = [];
      try {
        for (let result = first; !result.done; result = await iterator.next()) {
          const event = result.value;
          if (event.event === LLMStreamEventType.TEXT_DELTA) text += event.data.text;
          if (event.event === LLMStreamEventType.THINKING_DELTA) thinking += event.data.text;
          if (event.event === LLMStreamEventType.TOOL_CALL)
            toolCalls.push({ type: LLMMessagePartType.TOOL_CALL, ...event.data.call });
          yield event;
        }
      } catch (error) {
        // Too late to fail over. Whoever catches it only has the client-safe message, so the cause is logged here.
        if (error instanceof LLMError && !signal?.aborted) this.logAttempt(target, error);
        throw error;
      } finally {
        // Closes the driver's stream when the consumer stops early, so the provider connection doesn't leak.
        await iterator.return?.();
      }
      const parts: LLMMessagePart[] = [];
      if (thinking) parts.push({ type: LLMMessagePartType.THINKING, text: thinking });
      if (text) parts.push({ type: LLMMessagePartType.TEXT, text });
      parts.push(...toolCalls);
      yield { event: LLMStreamEventType.MESSAGE, data: { message: { role: LLMRole.ASSISTANT, parts } } };
      return;
    }
    throw new FailoverError(attempts);
  }

  /**
   * The target's driver for `capability` with its options. Throws an
   * LLMError, so the caller fails over, when the target can't be used.
   */
  private resolve<K extends "chat" | "decision" | "embedding">(target: LLMTarget, capability: K) {
    if ("error" in target) throw new LLMError(LLMErrorCode.BAD_REQUEST, target.error);
    const llmManifest = this.llmManifestsRegistry.find(target.llm);
    if (!llmManifest) throw new LLMError(LLMErrorCode.LLM_NOT_FOUND, `llm "${target.llm}" not found`);
    const resolved = this.llmDriversRegistry.resolve(llmManifest, capability, target.connection);
    if (!resolved) throw new LLMError(LLMErrorCode.BAD_REQUEST, `"${target.llm}" does not support ${capability}`);
    return { ...resolved, connectionId: target.connectionId };
  }
}
