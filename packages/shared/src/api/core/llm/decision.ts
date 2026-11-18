import { z } from "zod";

import { llmUsageSchema } from "./response.js";

/**
 * Decision (System One) questions and answers, in the wire shape TypeSafe
 * defined and Ollama, OpenRouter, Laya and others serve at /v1/systemone.
 * A decision model answers typed questions about a `state` with
 * probabilities instead of generating text.
 */

/** Free text or structured JSON, as the API accepts for state, instructions and criteria. */
const contentSchema = z.union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())]).nullable();

export enum LLMDecisionType {
  NOUL = "noul", // Yes/no; answered with the probability of yes.
  CHOICE = "choice", // Choice between options; answered with the probability of each option.
  SCORE = "score", // Score between levels; answered with the probability of each level.
  BOX = "box", // Locates something in an image asset; only some models (Jev 1.14) support it.
}

export const llmDecisionQuestionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(LLMDecisionType.NOUL),
    instructions: contentSchema.optional(),
    criteria: z.object({ true: contentSchema.optional(), false: contentSchema.optional() }).nullish(),
  }),
  z.object({
    type: z.literal(LLMDecisionType.CHOICE),
    instructions: contentSchema.optional(),
    /** Option name to description; a null description judges the option by its name. */
    criteria: z.record(z.string(), contentSchema),
  }),
  z.object({
    type: z.literal(LLMDecisionType.SCORE),
    instructions: contentSchema.optional(),
    /** Rubric levels, lowest first; the index is the score. */
    criteria: z.array(contentSchema).min(1),
  }),
  z.object({
    type: z.literal(LLMDecisionType.BOX),
    instructions: contentSchema.optional(),
  }),
]);
export type LLMDecisionQuestion = z.infer<typeof llmDecisionQuestionSchema>;

/** An image referenced by its key from inside `state`, instructions or criteria. */
export const llmDecisionAssetSchema = z.object({
  type: z.literal("image"),
  format: z.enum(["png", "jpg", "jpeg"]),
  data_base64: z.string(),
});

export const llmDecisionRequestSchema = z.object({
  state: contentSchema,
  /** Keyed by a name of the caller's choosing; answers come back under the same keys. */
  questions: z.record(z.string(), llmDecisionQuestionSchema),
  assets: z.record(z.string(), llmDecisionAssetSchema).optional(),
});
export type LLMDecisionRequest = z.infer<typeof llmDecisionRequestSchema>;

/** Probabilities are 0 to 1. Loose objects keep provider extras (OpenRouter adds confidence to noul). */
export const llmDecisionAnswerSchema = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal(LLMDecisionType.NOUL), noul: z.number() }),
  z.looseObject({
    type: z.literal(LLMDecisionType.CHOICE),
    choice: z.string(),
    confidence: z.number(),
    probabilities: z.record(z.string(), z.number()),
  }),
  z.looseObject({
    type: z.literal(LLMDecisionType.SCORE),
    /** Probability-weighted level, fractional, from 0 to levels - 1. */
    score: z.number(),
    confidence: z.number(),
    probabilities: z.record(z.string(), z.number()),
    legend: z.record(z.string(), z.unknown()).optional(),
  }),
  z.looseObject({
    type: z.literal(LLMDecisionType.BOX),
    /** Fractions of the image, measured from its top-left corner. */
    box: z.object({ top: z.number(), bottom: z.number(), left: z.number(), right: z.number() }),
    confidence: z.number().nullish(),
  }),
  /** The provider declined this question; the others still count. */
  z.looseObject({ type: z.literal("refusal") }),
]);
export type LLMDecisionAnswer = z.infer<typeof llmDecisionAnswerSchema>;

export const llmDecisionResponseSchema = z.object({
  /** The version that answered, which may differ from the alias requested. */
  model: z.string(),
  /** A question missing here was not answered. */
  answers: z.record(z.string(), llmDecisionAnswerSchema),
  usage: llmUsageSchema,
});
export type LLMDecisionResponse = z.infer<typeof llmDecisionResponseSchema>;
