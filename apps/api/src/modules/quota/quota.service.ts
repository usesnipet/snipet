import { ForbiddenException, Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus, PLAN_LIMITS, QUOTA_EXCEEDED, QUOTA_RESOURCES } from "@snipet/shared";
import { EntityManager, MoreThanOrEqual, Not } from "typeorm";

import { AgentRunEntity } from "../agent-run/agent-run.entity.js";
import { AgentEntity } from "../agent/agent.entity.js";
import { ApiKeyEntity } from "../api-key/api-key.entity.js";
import { AppEntity } from "../app/app.entity.js";
import { KnowledgeBaseEntity } from "../knowledge/base/knowledge-base.entity.js";
import { KnowledgeDocumentEntity } from "../knowledge/document/knowledge-document.entity.js";
import { KnowledgeSourceEntity } from "../knowledge/source/knowledge-source.entity.js";
import { LlmConnectionEntity } from "../llm-connection/llm-connection.entity.js";
import { PluginConnectionEntity } from "../plugin-connection/plugin-connection.entity.js";
import { TenantMemberEntity } from "../tenant/tenant-member.entity.js";
import { UsageRecordEntity } from "../usage/usage-record.entity.js";
import { CALL_INPUT_COST, CALL_OUTPUT_COST } from "../usage/usage.service.js";

import { QuotaPolicy } from "./quota.policy.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { PlanLimits, Quota, QuotaResource } from "@snipet/shared";
import type { EntityTarget, FindOptionsWhere, ObjectLiteral } from "typeorm";

/** What each count is a count of, within the context's tenant. */
const COUNTED: Record<
  QuotaResource,
  { target: EntityTarget<ObjectLiteral>; where?: () => FindOptionsWhere<ObjectLiteral> }
> = {
  members: { target: TenantMemberEntity },
  agents: { target: AgentEntity },
  apps: { target: AppEntity },
  // Managed connections are the platform's gift: they don't take the tenant's room.
  llmConnections: { target: LlmConnectionEntity, where: () => ({ managed: false }) },
  pluginConnections: { target: PluginConnectionEntity },
  apiKeys: { target: ApiKeyEntity },
  knowledgeBases: { target: KnowledgeBaseEntity },
  knowledgeSources: { target: KnowledgeSourceEntity },
  knowledgeDocuments: {
    target: KnowledgeDocumentEntity,
    where: () => ({ status: Not(KnowledgeDocumentStatus.DELETED) }),
  },
  runsPerMonth: { target: AgentRunEntity, where: () => ({ createdAt: MoreThanOrEqual(startOfMonth()) }) },
};

/** The first instant of the current calendar month, UTC. */
function startOfMonth(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** A 403 for something the tenant's plan doesn't allow; `code` tells the client to offer an upgrade. */
export class QuotaExceededException extends ForbiddenException {
  constructor(message: string, resource: QuotaResource | "fileSizeMb" | "manualSync", limit: number) {
    super({ statusCode: 403, message, code: QUOTA_EXCEEDED, resource, limit });
  }
}

/**
 * The tenant's plan limits, checked where things are created. A plan going
 * down deletes nothing: what's over the limit stays, only new things are refused.
 */
@Injectable()
export class QuotaService extends BaseService<AppContext> {
  constructor(
    manager: EntityManager,
    private readonly quotaPolicy: QuotaPolicy,
  ) {
    super(manager);
  }

  async limitsOf(ctx: AppContext): Promise<PlanLimits> {
    return PLAN_LIMITS[await this.quotaPolicy.planOf(ctx)];
  }

  // ponytail: count then insert, unlocked: two creates at once can pass the limit by one. Lock the tenant row if that matters.
  /** Throws unless the tenant has room for one more `resource`; `pending` counts things not in its table yet (invites). */
  async check(ctx: AppContext, resource: QuotaResource, pending = 0): Promise<void> {
    const limit = (await this.limitsOf(ctx)).counts[resource];
    if (limit === null) return;
    const used = (await this.count(ctx, resource)) + pending;
    if (used >= limit) {
      throw new QuotaExceededException(
        `You've reached your plan's limit of ${describe(resource)} (${limit}). Upgrade to add more.`,
        resource,
        limit,
      );
    }
  }

  /** How many more of `resource` fit; null when unlimited. */
  async remaining(ctx: AppContext, resource: QuotaResource): Promise<number | null> {
    const limit = (await this.limitsOf(ctx)).counts[resource];
    if (limit === null) return null;
    return Math.max(0, limit - (await this.count(ctx, resource)));
  }

  /** Throws for a knowledge file larger than the plan allows; the server's own cap is checked apart. */
  async checkFileSize(ctx: AppContext, bytes: number): Promise<void> {
    const { fileSizeMb } = await this.limitsOf(ctx);
    if (fileSizeMb !== null && bytes > fileSizeMb * 1024 * 1024) {
      throw new QuotaExceededException(`Your plan allows files up to ${fileSizeMb} MB.`, "fileSizeMb", fileSizeMb);
    }
  }

  /** Throws when a source synced less than the plan's manualSyncMinutes ago. */
  async checkManualSync(ctx: AppContext, lastSyncedAt: Date | null): Promise<void> {
    const { manualSyncMinutes } = await this.limitsOf(ctx);
    if (!lastSyncedAt || Date.now() - lastSyncedAt.getTime() >= manualSyncMinutes * 60_000) return;
    throw new QuotaExceededException(
      `Your plan syncs a source by hand once every ${manualSyncMinutes} minutes.`,
      "manualSync",
      manualSyncMinutes,
    );
  }

  // ponytail: checked before a run, recorded after: calls already started finish past the limit. Reserve credits per call if that overshoot matters.
  /** Whether the month's managed LLM usage is still under the plan's managedCreditsUsd. */
  async hasManagedCredits(ctx: AppContext): Promise<boolean> {
    const { managedCreditsUsd } = await this.limitsOf(ctx);
    return managedCreditsUsd === null || (await this.managedSpentUsd(ctx)) < managedCreditsUsd;
  }

  /** For the plan page: the plan, its limits and every count. */
  async quota(ctx: AppContext): Promise<Quota> {
    const plan = await this.quotaPolicy.planOf(ctx);
    const [counts, managedSpentUsd] = await Promise.all([
      Promise.all(QUOTA_RESOURCES.map((resource) => this.count(ctx, resource))),
      this.managedSpentUsd(ctx),
    ]);
    const usage = Object.fromEntries(QUOTA_RESOURCES.map((resource, i) => [resource, counts[i]]));
    return { plan, limits: PLAN_LIMITS[plan], usage: usage as Quota["usage"], managedSpentUsd };
  }

  /** What the calls on managed connections cost this calendar month, in USD; unpriced calls count nothing. */
  private async managedSpentUsd(ctx: AppContext): Promise<number> {
    const query = this.repositoryOf(ctx, UsageRecordEntity)
      .createQueryBuilder("u")
      .innerJoin(LlmConnectionEntity, "c", `c.id = u."connectionId" AND c.managed`)
      .select(`COALESCE(SUM(${CALL_INPUT_COST} + ${CALL_OUTPUT_COST}), 0)::float8`, "spent")
      .where(`u."createdAt" >= :start`, { start: startOfMonth() });
    const row = await ctx.scopeQuery(query).getRawOne<{ spent: number }>();
    return row?.spent ?? 0;
  }

  private count(ctx: AppContext, resource: QuotaResource): Promise<number> {
    const { target, where } = COUNTED[resource];
    return this.repositoryOf(ctx, target).countBy(where?.() ?? {});
  }
}

/** The resource as the error message names it. */
function describe(resource: QuotaResource): string {
  const names: Record<QuotaResource, string> = {
    members: "members (pending invites included)",
    agents: "agents",
    apps: "apps",
    llmConnections: "LLM connections",
    pluginConnections: "plugin connections",
    apiKeys: "API keys",
    knowledgeBases: "knowledge bases",
    knowledgeSources: "knowledge sources",
    knowledgeDocuments: "knowledge documents",
    runsPerMonth: "runs a month",
  };
  return names[resource];
}
