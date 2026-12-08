import { z } from "zod";

/** What a tenant pays for. Self-host is the edition without a license: nothing is limited. */
export enum Plan {
  SelfHost = "self-host",
  Free = "free",
  Pro = "pro",
}

/** The things a plan caps by how many the tenant has (runs: how many it started this calendar month, UTC). */
export const QUOTA_RESOURCES = [
  "members",
  "agents",
  "apps",
  "llmConnections",
  "pluginConnections",
  "apiKeys",
  "knowledgeBases",
  "knowledgeSources",
  "knowledgeDocuments",
  "runsPerMonth",
] as const;
export type QuotaResource = (typeof QUOTA_RESOURCES)[number];

/** A plan's limits; null is unlimited. */
export interface PlanLimits {
  /** Members count with pending invites. */
  counts: Record<QuotaResource, number | null>;
  /** Largest knowledge file; null leaves only the server's KNOWLEDGE_MAX_FILE_MB. */
  fileSizeMb: number | null;
  /** How long after its last sync a knowledge source is synced again unasked. */
  resyncHours: number;
  /** Shortest wait between two syncs of a source asked by hand; 0 is none. */
  manualSyncMinutes: number;
  /** What the platform's managed LLM connections may cost the tenant a calendar month (UTC), in USD; null is unlimited. */
  managedCreditsUsd: number | null;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  [Plan.SelfHost]: {
    counts: {
      members: null,
      agents: null,
      apps: null,
      llmConnections: null,
      pluginConnections: null,
      apiKeys: null,
      knowledgeBases: null,
      knowledgeSources: null,
      knowledgeDocuments: null,
      runsPerMonth: null,
    },
    fileSizeMb: null,
    resyncHours: 6,
    manualSyncMinutes: 0,
    managedCreditsUsd: null,
  },
  [Plan.Free]: {
    counts: {
      members: 3,
      agents: 3,
      apps: 1,
      llmConnections: 2,
      pluginConnections: 5,
      apiKeys: 2,
      knowledgeBases: 2,
      knowledgeSources: 2,
      knowledgeDocuments: 200,
      runsPerMonth: 1000,
    },
    fileSizeMb: 10,
    resyncHours: 24,
    manualSyncMinutes: 60,
    managedCreditsUsd: 1,
  },
  [Plan.Pro]: {
    counts: {
      members: 25,
      agents: 50,
      apps: 20,
      llmConnections: 20,
      pluginConnections: 50,
      apiKeys: 20,
      knowledgeBases: 20,
      knowledgeSources: 30,
      knowledgeDocuments: 20_000,
      runsPerMonth: 50_000,
    },
    fileSizeMb: 50,
    resyncHours: 6,
    manualSyncMinutes: 5,
    managedCreditsUsd: 20,
  },
};

/** The tenant's plan, its limits and how much of each count it uses. */
export const quotaSchema = z.object({
  plan: z.enum(Plan),
  limits: z.object({
    counts: z.record(z.enum(QUOTA_RESOURCES), z.number().nullable()),
    fileSizeMb: z.number().nullable(),
    resyncHours: z.number(),
    manualSyncMinutes: z.number(),
    managedCreditsUsd: z.number().nullable(),
  }),
  usage: z.record(z.enum(QUOTA_RESOURCES), z.number()),
  /** What the managed LLM connections cost this calendar month (UTC), in USD. */
  managedSpentUsd: z.number(),
});
export type Quota = z.infer<typeof quotaSchema>;

/** The `code` of a 403 refused by the plan; the body also has `resource` and `limit`. */
export const QUOTA_EXCEEDED = "quota_exceeded";
