import { AppContext } from "#src/common/context/app-context.js";
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_STALE_SECS, withHeartbeat } from "#src/common/worker/heartbeat.js";
import { poll } from "#src/common/worker/poll.js";
import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { env } from "#src/env.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus, KnowledgeSourceStatus, PLAN_LIMITS } from "@snipet/shared";
import { EntityManager, In, Not } from "typeorm";

import { KnowledgeDocumentEntity } from "../../document/knowledge-document.entity.js";
import { KnowledgeSourceEntity } from "../knowledge-source.entity.js";

import type { SourceItem } from "#src/core/knowledge/source.driver.js";
import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import type { QueryDeepPartialEntity } from "typeorm";

/** Longest sync error kept on a source. */
const MAX_ERROR_LENGTH = 1000;

/** Thrown between pages once the worker is stopping. */
class SyncInterrupted extends Error {}

/**
 * Syncs knowledge sources: brings a source's documents in line with what its
 * driver lists. New and changed ones go pending for the indexing, gone ones
 * go deleted; that is all it does. KNOWLEDGE_SYNC_CONCURRENCY loops each claim
 * one pending source at a time, so a slow source never holds the others up.
 * A syncing source beats; one whose beats stopped, its worker dead, fails.
 */
@Injectable()
export class KnowledgeSourceSyncWorker
  extends BaseService<AppContext>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KnowledgeSourceSyncWorker.name);
  private readonly stopping = new AbortController();
  private loops: Promise<void>[] = [];

  constructor(
    manager: EntityManager,
    private readonly knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
    private readonly knowledgeSourceManifestRegistry: KnowledgeSourceManifestRegistry,
    private readonly quotaService: QuotaService,
  ) {
    super(manager);
  }

  onApplicationBootstrap(): void {
    // Claims sources of every tenant, then syncs each in its own tenant.
    const ctx = AppContext.create("worker:knowledge-sync").unscoped();
    this.loops = Array.from({ length: env.KNOWLEDGE_SYNC_CONCURRENCY }, () =>
      poll(
        this.stopping.signal,
        env.KNOWLEDGE_POLL_INTERVAL_MS,
        () => this.syncNext(ctx),
        (error) => this.logger.error(`knowledge sync round failed: ${String(error)}`),
      ),
    );
    this.loops.push(
      poll(
        this.stopping.signal,
        HEARTBEAT_INTERVAL_MS,
        async () => (await this.failInterrupted(ctx), false),
        (error) => this.logger.error(`knowledge sync recovery failed: ${String(error)}`),
      ),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.loops);
  }

  /** Hourly: synced and failed sources whose last sync is older than their tenant plan's resyncHours go pending. */
  @Cron(CronExpression.EVERY_HOUR)
  async scheduleDue(): Promise<void> {
    await this.markDue().catch((error: unknown) =>
      this.logger.error(`knowledge sync scheduling failed: ${String(error)}`),
    );
  }

  // ponytail: a plan lookup and an update per tenant with due sources; group tenants by plan in one query when they are many.
  private async markDue(): Promise<void> {
    const ctx = AppContext.create("cron:knowledge-due").unscoped();
    const soonestHours = Math.min(...Object.values(PLAN_LIMITS).map((limits) => limits.resyncHours));
    const tenants = await this.due(ctx, soonestHours)
      .select('DISTINCT "tenantId"', "tenantId")
      .getRawMany<{ tenantId: string }>();
    for (const { tenantId } of tenants) {
      const tenantCtx = ctx.withTenant(tenantId);
      const { resyncHours } = await this.quotaService.limitsOf(tenantCtx);
      // Scoped after update(): a query builder ignores the repository's tenant, and an UPDATE has no alias.
      const update = this.due(tenantCtx, resyncHours).update().set({ status: KnowledgeSourceStatus.PENDING });
      await tenantCtx.scopeQuery(update).execute();
    }
  }

  /**
   * The enabled, synced or failed sources last synced more than `hours` ago,
   * of every tenant: scope it yourself. Conditions are strings, not where objects: TypeORM
   * renders an object with the select's alias, which markDue's UPDATE lacks.
   */
  private due(ctx: AppContext, hours: number) {
    const statuses = [KnowledgeSourceStatus.SYNCED, KnowledgeSourceStatus.FAILED];
    return this.repositoryOf(ctx, KnowledgeSourceEntity)
      .createQueryBuilder()
      .where("enabled")
      .andWhere("status IN (:...statuses)", { statuses })
      .andWhere(`("lastSyncedAt" IS NULL OR "lastSyncedAt" < now() - make_interval(hours => :hours))`, { hours });
  }

  /**
   * Syncs a dead worker left, their beats stopped, fail for the user or the
   * schedule to retry: not queued again, as a source that kills its worker
   * would loop. Those of live workers keep beating and are left alone.
   */
  async failInterrupted(ctx: AppContext): Promise<void> {
    const result: unknown = await this.query(
      ctx,
      `UPDATE knowledge_sources SET status = $2, "lastSyncedError" = $3, "updatedAt" = now()
       WHERE status = $1 AND ("heartbeatAt" IS NULL OR "heartbeatAt" < now() - make_interval(secs => $4))`,
      [KnowledgeSourceStatus.SYNCING, KnowledgeSourceStatus.FAILED, "Failed to sync", HEARTBEAT_STALE_SECS],
    );
    // TypeORM returns [rows, affected] for an UPDATE on postgres.
    const affected = Array.isArray(result) ? Number(result[1]) : 0;
    if (affected) this.logger.warn(`${affected} knowledge source syncs left by a dead worker marked failed`);
  }

  /** Claims and syncs one pending source; false when there was none. */
  async syncNext(ctx: AppContext): Promise<boolean> {
    const source = await this.claim(ctx);
    if (!source) return false;
    const tenantCtx = ctx.withTenant(source.tenantId);
    await withHeartbeat(
      () =>
        this.query(tenantCtx, `UPDATE knowledge_sources SET "heartbeatAt" = now() WHERE id = $1 AND status = $2`, [
          source.id,
          KnowledgeSourceStatus.SYNCING,
        ]),
      () => this.sync(tenantCtx, source),
      (error) => this.logger.warn(`knowledge source ${source.id} heartbeat failed: ${String(error)}`),
    );
    return true;
  }

  /**
   * Marks a pending enabled source as syncing and returns it; other workers
   * skip it. The tenant with the fewest syncs running goes first, then the
   * oldest source, so one tenant's many sources don't hold the others back.
   */
  async claim(ctx: AppContext): Promise<KnowledgeSourceEntity | null> {
    const result: unknown = await this.query(
      ctx,
      `WITH running AS (
         SELECT "tenantId", count(*) AS n FROM knowledge_sources WHERE status = $2 GROUP BY "tenantId"
       ), picked AS (
         SELECT s.id FROM knowledge_sources s LEFT JOIN running r ON r."tenantId" = s."tenantId"
         WHERE s.status = $1 AND s.enabled
         ORDER BY COALESCE(r.n, 0), s."updatedAt" LIMIT 1 FOR UPDATE OF s SKIP LOCKED
       )
       UPDATE knowledge_sources s SET status = $2, "heartbeatAt" = now() FROM picked WHERE s.id = picked.id RETURNING s.id`,
      [KnowledgeSourceStatus.PENDING, KnowledgeSourceStatus.SYNCING],
    );
    // TypeORM returns [rows, affected] for an UPDATE ... RETURNING on postgres.
    const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as { id: string }[];
    if (!rows.length) return null;
    // Loaded through the repository so the sealed config is opened.
    return this.repositoryOf(ctx, KnowledgeSourceEntity).findOneBy({ id: rows[0].id });
  }

  /**
   * Syncs a claimed source and records the outcome; never throws for the
   * source's own failures. Stopped by a shutdown, it goes back to pending.
   * The indexed documents are never touched by a failed sync.
   */
  async sync(ctx: AppContext, source: KnowledgeSourceEntity): Promise<void> {
    let status = KnowledgeSourceStatus.SYNCED;
    let lastSyncedError: string | null = null;
    try {
      await this.listAll(ctx, source);
    } catch (error) {
      if (error instanceof SyncInterrupted) {
        await this.finish(ctx, source, { status: KnowledgeSourceStatus.PENDING });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`sync knowledge source ${source.name} (${source.driver}) ${source.id}: ${message}`);
      status = KnowledgeSourceStatus.FAILED;
      lastSyncedError = message.slice(0, MAX_ERROR_LENGTH);
    }
    await this.finish(ctx, source, { status, lastSyncedAt: new Date(), lastSyncedError });
  }

  /** Only while still syncing: a source deleted meanwhile is left alone. */
  private async finish(
    ctx: AppContext,
    source: KnowledgeSourceEntity,
    outcome: QueryDeepPartialEntity<KnowledgeSourceEntity>,
  ): Promise<void> {
    await this.repositoryOf(ctx, KnowledgeSourceEntity).update(
      { id: source.id, status: KnowledgeSourceStatus.SYNCING },
      outcome,
    );
  }

  /**
   * Health check, then every page from the start, each upserted in its own
   * transaction, then what the listing left out goes deleted. A listing that
   * fails midway deletes nothing.
   */
  private async listAll(ctx: AppContext, source: KnowledgeSourceEntity): Promise<void> {
    const manifest = this.knowledgeSourceManifestRegistry.get(source.driver);
    const { driver, options } = this.knowledgeSourceDriverRegistry.resolve(manifest, "source", source.config)!;
    if (!driver.list) return;
    const health = this.knowledgeSourceDriverRegistry.resolve(manifest, "healthCheck", source.config);
    if (health) {
      const result = await health.driver.checkHealth(health.options);
      if (!result.isHealthy) throw new Error(`health check failed: ${result.error ?? "unknown error"}`);
    }
    const listedAt = new Date();
    let cursor: string | null = null;
    do {
      if (this.stopping.signal.aborted) throw new SyncInterrupted();
      const page = await driver.list(options, cursor);
      const items = await this.withinQuota(ctx, source, page.items);
      await this.transaction(ctx, (ctx) => this.apply(ctx, source, items, listedAt));
      if (items.length < page.items.length) await this.quotaService.check(ctx, "knowledgeDocuments");
      cursor = page.cursor;
    } while (cursor);
    await this.deleteUnlisted(ctx, source, listedAt);
  }

  /**
   * The page's items the plan has room for: those the source already has, and
   * as many new ones as fit. When some are left out, listAll then fails the
   * sync with the plan's error, keeping what fit and deleting nothing.
   */
  private async withinQuota(
    ctx: AppContext,
    source: KnowledgeSourceEntity,
    items: SourceItem[],
  ): Promise<SourceItem[]> {
    const room = await this.quotaService.remaining(ctx, "knowledgeDocuments");
    if (room === null || !items.length) return items;
    const known = await this.repositoryOf(ctx, KnowledgeDocumentEntity).find({
      select: { externalId: true },
      where: {
        sourceId: source.id,
        externalId: In(items.map((item) => item.externalId)),
        status: Not(KnowledgeDocumentStatus.DELETED),
      },
    });
    const knownIds = new Set(known.map((document) => document.externalId));
    let left = room;
    return items.filter((item) => knownIds.has(item.externalId) || left-- > 0);
  }

  /**
   * Upserts the page's documents: a new version (or one that came back after
   * being deleted) goes pending with its tries reset; the same version keeps
   * its status, so a failed document isn't retried until it changes.
   */
  private async apply(
    ctx: AppContext,
    source: KnowledgeSourceEntity,
    items: SourceItem[],
    listedAt: Date,
  ): Promise<void> {
    if (!items.length) return;
    // Postgres refuses a row updated twice by one upsert; the last listing of a key wins.
    const byExternalId = [...new Map(items.map((item) => [item.externalId, item])).values()];
    const changed = `(d.version <> EXCLUDED.version OR d.status = '${KnowledgeDocumentStatus.DELETED}')`;
    await (ctx.tx ?? this.manager).query(
      `INSERT INTO knowledge_documents AS d ("tenantId", "knowledgeBaseId", "sourceId", "externalId", version, title, url, "mimeType", size, "seenAt")
       SELECT $5, $1, $2, i."externalId", i.version, i.title, i.url, i."mimeType", i.size, $3::timestamptz
       FROM jsonb_to_recordset($4::jsonb) AS i("externalId" text, version text, title text, url text, "mimeType" text, size bigint)
       ON CONFLICT ("sourceId", "externalId") DO UPDATE SET
         title = EXCLUDED.title,
         url = EXCLUDED.url,
         "seenAt" = EXCLUDED."seenAt",
         "mimeType" = COALESCE(EXCLUDED."mimeType", d."mimeType"),
         size = EXCLUDED.size,
         status = CASE WHEN ${changed} THEN '${KnowledgeDocumentStatus.PENDING}' ELSE d.status END,
         attempts = CASE WHEN ${changed} THEN 0 ELSE d.attempts END,
         error = CASE WHEN ${changed} THEN NULL ELSE d.error END,
         "updatedAt" = CASE WHEN ${changed} THEN now() ELSE d."updatedAt" END,
         version = EXCLUDED.version`,
      [
        source.knowledgeBaseId,
        source.id,
        listedAt,
        JSON.stringify(
          byExternalId.map(({ externalId, version, title, url, mimeType, size }) => ({
            externalId,
            version,
            title,
            url,
            mimeType,
            size,
          })),
        ),
        source.tenantId,
      ],
    );
  }

  /** After a complete listing: the source's documents it didn't have are gone. */
  private async deleteUnlisted(ctx: AppContext, source: KnowledgeSourceEntity, listedAt: Date): Promise<void> {
    await this.query(
      ctx,
      `UPDATE knowledge_documents SET status = $1, "updatedAt" = now()
       WHERE "sourceId" = $2 AND status <> $1 AND ("seenAt" IS NULL OR "seenAt" < $3::timestamptz)`,
      [KnowledgeDocumentStatus.DELETED, source.id, listedAt],
    );
  }
}
