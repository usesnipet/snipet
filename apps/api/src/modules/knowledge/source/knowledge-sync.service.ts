import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { Injectable, Logger } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { KnowledgeDocumentStatus } from "@snipet/shared";
import { EntityManager } from "typeorm";

import { KnowledgeSource } from "./knowledge-source.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { SourceChange } from "#src/core/knowledge/source.driver.js";

/** Longest sync error kept on a source. */
const MAX_ERROR_LENGTH = 1000;

/** How long after its last sync a source is synced again unasked. */
const SYNC_EVERY_MS = 15 * 60_000;

/**
 * Brings a source's documents in line with what its driver lists: new and
 * changed ones go pending for the worker, gone ones go deleted. The indexed
 * documents are never touched by a failed sync. The worker runs it; the API
 * only asks for a sync through `syncRequestedAt`.
 */
@Injectable()
export class KnowledgeSyncService extends BaseService<AppContext> {
  private readonly logger = new Logger(KnowledgeSyncService.name);

  constructor(
    manager: EntityManager,
    private readonly knowledgeSourceDriverRegistry: KnowledgeSourceDriverRegistry,
    private readonly knowledgeSourceManifestRegistry: KnowledgeSourceManifestRegistry,
  ) {
    super(manager);
  }

  /**
   * Syncs up to `limit` enabled sources that are due: asked for, never
   * synced, or last synced SYNC_EVERY_MS ago; asked-for ones first. Returns
   * how many it synced; ones another process is syncing don't count.
   */
  async syncDue(ctx: AppContext, limit: number): Promise<number> {
    const dueSources = await this.repositoryOf(ctx, KnowledgeSource)
      .createQueryBuilder("source")
      .select("source.id")
      .where("source.enabled")
      .andWhere(
        `(source."syncRequestedAt" IS NOT NULL OR source."lastSyncedAt" IS NULL
          OR source."lastSyncedAt" < now() - make_interval(secs => :seconds))`,
        { seconds: SYNC_EVERY_MS / 1000 },
      )
      .orderBy(`source."syncRequestedAt"`, "ASC", "NULLS LAST")
      .addOrderBy(`source."lastSyncedAt"`, "ASC", "NULLS FIRST")
      .limit(limit)
      .getMany();
    let synced = 0;
    for (const { id } of dueSources) if (await this.sync(ctx, id)) synced++;
    return synced;
  }

  /**
   * Syncs one source and records the outcome on it. Never throws for the
   * source's own failures. Returns false, doing nothing, when another process
   * is syncing it.
   */
  async sync(ctx: AppContext, sourceId: string): Promise<boolean> {
    // A session lock, held on one connection across the per-page transactions; it goes with the connection if the process dies.
    const queryRunner = this.manager.dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      const [{ locked }] = (await queryRunner.query(`SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked`, [
        sourceId,
      ])) as { locked: boolean }[];
      if (!locked) return false;
      try {
        await this.syncLocked(ctx, sourceId);
      } finally {
        await queryRunner.query(`SELECT pg_advisory_unlock(hashtextextended($1, 0))`, [sourceId]);
      }
      return true;
    } finally {
      await queryRunner.release();
    }
  }

  private async syncLocked(ctx: AppContext, sourceId: string): Promise<void> {
    const sourceRepo = this.repositoryOf(ctx, KnowledgeSource);
    const source = await sourceRepo
      .createQueryBuilder("source")
      .addSelect("source.cursor")
      .where("source.id = :sourceId", { sourceId })
      .getOne();
    if (!source) return;
    // Cleared first: a request made while this sync runs stays, and syncs again after it.
    await sourceRepo.update(source.id, { syncRequestedAt: null });
    let lastSyncedError: string | null = null;
    try {
      await this.listChanges(ctx, source);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`sync knowledge source ${source.name} (${source.driver}) ${source.id}: ${message}`);
      lastSyncedError = message.slice(0, MAX_ERROR_LENGTH);
    }
    await sourceRepo.update(source.id, { lastSyncedAt: new Date(), lastSyncedError });
  }

  /** Health check, then every page of changes, each saved with its cursor in one transaction. */
  private async listChanges(ctx: AppContext, source: KnowledgeSource): Promise<void> {
    const manifest = this.knowledgeSourceManifestRegistry.get(source.driver);
    const health = this.knowledgeSourceDriverRegistry.resolve(manifest, "healthCheck", source.config);
    if (health) {
      const result = await health.driver.checkHealth(health.options);
      if (!result.isHealthy) throw new Error(`health check failed: ${result.error ?? "unknown error"}`);
    }
    const { driver, options } = this.knowledgeSourceDriverRegistry.resolve(manifest, "source", source.config)!;

    // A complete listing starts over each time: resuming one would leave out what the failed run saw.
    const listedAt = new Date();
    let cursor = driver.listsEverything ? null : source.cursor;
    let hasMore: boolean;
    do {
      const page = await driver.changes(options, cursor);
      if (page.hasMore && !page.cursor) throw new Error("the source has more changes but gave no cursor");
      cursor = page.cursor;
      hasMore = page.hasMore;
      await this.transaction(ctx, async (ctx) => {
        await this.apply(ctx, source, page.items, listedAt);
        if (!driver.listsEverything) await this.repositoryOf(ctx, KnowledgeSource).update(source.id, { cursor });
      });
    } while (hasMore);
    if (driver.listsEverything) await this.deleteUnlisted(ctx, source, listedAt);
  }

  /**
   * Upserts the page's documents: a new version (or one that came back after
   * being deleted) goes pending with its tries reset; the same version keeps
   * its status, so a failed document isn't retried until it changes.
   */
  private async apply(ctx: AppContext, source: KnowledgeSource, items: SourceChange[], listedAt: Date): Promise<void> {
    // Postgres refuses a row updated twice by one upsert; the last listing of a key wins.
    const byExternalId = new Map(items.map((item) => [item.externalId, item]));
    const present = [...byExternalId.values()].filter((item) => !item.deleted);
    const gone = [...byExternalId.values()].filter((item) => item.deleted).map((item) => item.externalId);
    const db = ctx.tx ?? this.manager;
    if (present.length) {
      const changed = `(d.version <> EXCLUDED.version OR d.status = '${KnowledgeDocumentStatus.DELETED}')`;
      await db.query(
        `INSERT INTO knowledge_documents AS d ("knowledgeBaseId", "sourceId", "externalId", version, title, url, "mimeType", "seenAt")
         SELECT $1, $2, i."externalId", i.version, i.title, i.url, i."mimeType", $3::timestamptz
         FROM jsonb_to_recordset($4::jsonb) AS i("externalId" text, version text, title text, url text, "mimeType" text)
         ON CONFLICT ("sourceId", "externalId") DO UPDATE SET
           title = EXCLUDED.title,
           url = EXCLUDED.url,
           "seenAt" = EXCLUDED."seenAt",
           "mimeType" = COALESCE(EXCLUDED."mimeType", d."mimeType"),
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
            present.map(({ externalId, version, title, url, mimeType }) => ({
              externalId,
              version,
              title,
              url,
              mimeType,
            })),
          ),
        ],
      );
    }
    if (gone.length) {
      await db.query(
        `UPDATE knowledge_documents SET status = $1, "updatedAt" = now()
         WHERE "sourceId" = $2 AND "externalId" = ANY($3) AND status <> $1`,
        [KnowledgeDocumentStatus.DELETED, source.id, gone],
      );
    }
  }

  /** After a complete listing: the source's documents it didn't have are gone. */
  private async deleteUnlisted(ctx: AppContext, source: KnowledgeSource, listedAt: Date): Promise<void> {
    await (ctx.tx ?? this.manager).query(
      `UPDATE knowledge_documents SET status = $1, "updatedAt" = now()
       WHERE "sourceId" = $2 AND status <> $1 AND ("seenAt" IS NULL OR "seenAt" < $3::timestamptz)`,
      [KnowledgeDocumentStatus.DELETED, source.id, listedAt],
    );
  }
}
