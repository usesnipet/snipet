import { ensureDatabase } from "@snipet/server-common";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DataSource } from "typeorm";

import { env } from "../src/env.js";
import { sealConfig } from "../src/infra/database/seal-config.js";

import type { MigrationInterface } from "typeorm";

type MigrationClass = new () => MigrationInterface;

/** The last migration of 0.8.0. */
const LAST_RELEASED = "1797300000000";

const migrationsDir = join(import.meta.dirname, "../src/migrations");

/** The migrations up to `last`, or all of them. */
async function migrationsUpTo(last?: string): Promise<MigrationClass[]> {
  const files = readdirSync(migrationsDir).filter((file) => !last || file.slice(0, last.length) <= last);
  const modules = await Promise.all(
    files.map((file) => import(join(migrationsDir, file)) as Promise<Record<string, unknown>>),
  );
  // Some files export helpers too.
  return modules
    .flatMap((module) => Object.values(module))
    .filter((value): value is MigrationClass => typeof value === "function" && "up" in (value.prototype ?? {}));
}

describe("App migrations (e2e)", () => {
  /** Runs `work` on a connection to the suite's database, with `migrations` to run. */
  async function connected(
    migrations: MigrationClass[],
    work: (dataSource: DataSource) => Promise<void>,
  ): Promise<void> {
    const dataSource = await new DataSource({ type: "postgres", url: env.DATABASE_URL, migrations }).initialize();
    try {
      await work(dataSource);
    } finally {
      await dataSource.destroy();
    }
  }

  it("keeps a 0.8.0 app's settings and end users, and the agent all its sessions used", async () => {
    const [support, sales] = [randomUUID(), randomUUID()];
    const apps = { oneAgent: randomUUID(), twoAgents: randomUUID(), unused: randomUUID() };
    await ensureDatabase(env.DATABASE_URL);

    await connected(await migrationsUpTo(LAST_RELEASED), async (dataSource) => {
      // TypeORM adds it by itself only when it has entities, which this connection doesn't.
      await dataSource.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
      await dataSource.runMigrations();
      await dataSource.query(`INSERT INTO "agents" ("id", "name") VALUES ($1, 'Support'), ($2, 'Sales')`, [
        support,
        sales,
      ]);
      for (const id of Object.values(apps)) {
        await dataSource.query(
          `INSERT INTO "apps" ("id", "name", "allowedOrigins", "allowAnonymous") VALUES ($1, 'App', $2, true)`,
          [id, ["https://example.com"]],
        );
      }
      for (const [appId, agentId, externalUserId] of [
        [apps.oneAgent, support, "ana"],
        [apps.oneAgent, support, "beto"],
        [apps.twoAgents, support, "ana"],
        [apps.twoAgents, sales, "ana"],
      ]) {
        await dataSource.query(
          `INSERT INTO "agent_sessions" ("appId", "agentId", "externalUserId", "title") VALUES ($1, $2, $3, 'Chat')`,
          [appId, agentId, externalUserId],
        );
      }
    });

    await connected(await migrationsUpTo(), async (dataSource) => {
      await dataSource.runMigrations();

      const rows: { id: string; appKey: string; agentId: string | null; config: string }[] = await dataSource.query(
        `SELECT "id", "appKey", "agentId", "config" FROM "apps"`,
      );
      expect(Object.fromEntries(rows.map(({ id, agentId }) => [id, agentId]))).toEqual({
        [apps.oneAgent]: support,
        [apps.twoAgents]: null,
        [apps.unused]: null,
      });
      for (const { appKey, config } of rows) {
        expect(appKey).toBe("web");
        expect(sealConfig.from(config)).toEqual({ allowedOrigins: ["https://example.com"], public: true });
      }

      const owners: unknown = await dataSource.query(
        `SELECT e."externalId", COUNT(*)::int AS "sessions"
         FROM "agent_sessions" s JOIN "end_users" e ON e."id" = s."endUserId" AND e."appId" = s."appId"
         GROUP BY e."appId", e."externalId" ORDER BY e."externalId", "sessions"`,
      );
      expect(owners).toEqual([
        { externalId: "ana", sessions: 1 },
        { externalId: "ana", sessions: 2 },
        { externalId: "beto", sessions: 1 },
      ]);
    });
  });
});
