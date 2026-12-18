import { sealConfig } from "#src/infra/database/seal-config.js";
import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Apps become connections to an app manifest. Every existing app is a web
 * widget: its origins and anonymous switch move into its sealed config.
 * agentId is the one agent the app's end users talk to. Until now each request
 * named one, so an app whose sessions all used the same agent keeps it; any
 * other (several agents, or no sessions) answers nothing until one is picked.
 */
export class AppManifests1797400000000 implements MigrationInterface {
  name = "AppManifests1797400000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "apps" ADD "appKey" character varying(255) NOT NULL DEFAULT 'web'`);
    await queryRunner.query(`ALTER TABLE "apps" ALTER COLUMN "appKey" DROP DEFAULT`);
    await queryRunner.query(`ALTER TABLE "apps" ADD "agentId" uuid`);
    await queryRunner.query(
      `UPDATE "apps" a SET "agentId" = s."agentId"
       FROM (
         SELECT "appId", (array_agg("agentId"))[1] AS "agentId"
         FROM "agent_sessions"
         WHERE "appId" IS NOT NULL
         GROUP BY "appId"
         HAVING COUNT(DISTINCT "agentId") = 1
       ) s
       WHERE s."appId" = a."id"`,
    );
    await queryRunner.query(`ALTER TABLE "apps" ADD "config" text`);
    // Sealed here, not in SQL: the key is the app's.
    const apps = (await queryRunner.query(`SELECT "id", "allowedOrigins", "allowAnonymous" FROM "apps"`)) as {
      id: string;
      allowedOrigins: string[];
      allowAnonymous: boolean;
    }[];
    for (const { id, allowedOrigins, allowAnonymous } of apps) {
      await queryRunner.query(`UPDATE "apps" SET "config" = $1 WHERE "id" = $2`, [
        sealConfig.to({ allowedOrigins, public: allowAnonymous }),
        id,
      ]);
    }
    await queryRunner.query(`ALTER TABLE "apps" ALTER COLUMN "config" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "allowedOrigins"`);
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "allowAnonymous"`);
    await queryRunner.query(`CREATE INDEX "IDX_4efefab8d73c708b38e231959b" ON "apps" ("agentId")`);
    await queryRunner.query(
      `ALTER TABLE "apps" ADD CONSTRAINT "FK_4efefab8d73c708b38e231959b4" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  /** Back to web widgets only: apps of other kinds are deleted. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "apps" WHERE "appKey" <> 'web'`);
    await queryRunner.query(`ALTER TABLE "apps" DROP CONSTRAINT "FK_4efefab8d73c708b38e231959b4"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_4efefab8d73c708b38e231959b"`);
    await queryRunner.query(`ALTER TABLE "apps" ADD "allowedOrigins" text array NOT NULL DEFAULT '{}'`);
    await queryRunner.query(`ALTER TABLE "apps" ADD "allowAnonymous" boolean NOT NULL DEFAULT false`);
    const apps = (await queryRunner.query(`SELECT "id", "config" FROM "apps"`)) as { id: string; config: string }[];
    for (const { id, config } of apps) {
      const { allowedOrigins = [], public: allowAnonymous = false } = sealConfig.from(config) as {
        allowedOrigins?: string[];
        public?: boolean;
      };
      await queryRunner.query(`UPDATE "apps" SET "allowedOrigins" = $1, "allowAnonymous" = $2 WHERE "id" = $3`, [
        allowedOrigins,
        allowAnonymous,
        id,
      ]);
    }
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "config"`);
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "agentId"`);
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "appKey"`);
  }
}
