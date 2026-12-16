import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * An app's end users get their own table, in place of the external id repeated
 * on sessions, memories and usage. Usage of an app already deleted loses whose
 * it was: there's no app left for the end user to belong to.
 */
export class EndUsers1797600000000 implements MigrationInterface {
  name = "EndUsers1797600000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "end_users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "appId" uuid NOT NULL, "externalId" character varying(255) NOT NULL, "name" text, CONSTRAINT "UQ_end_users_app_external" UNIQUE ("appId", "externalId"), CONSTRAINT "PK_end_users" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "end_users" ADD CONSTRAINT "FK_e64205667e47b6ea8adb33e2b22" FOREIGN KEY ("appId") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "end_users" ADD CONSTRAINT "FK_09222f84b21f50f7b416a082aae" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `INSERT INTO "end_users" ("tenantId", "appId", "externalId")
       SELECT a."tenantId", a."id", seen."externalUserId"
       FROM (
         SELECT "appId", "externalUserId" FROM "agent_sessions"
         UNION SELECT "appId", "externalUserId" FROM "memory_profiles"
         UNION SELECT "appId", "externalUserId" FROM "usage_records"
       ) seen
       JOIN "apps" a ON a."id" = seen."appId"
       WHERE seen."externalUserId" IS NOT NULL`,
    );
    for (const table of ["agent_sessions", "memory_profiles", "usage_records"]) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD "endUserId" uuid`);
      await queryRunner.query(
        `UPDATE "${table}" t SET "endUserId" = e."id" FROM "end_users" e WHERE e."appId" = t."appId" AND e."externalId" = t."externalUserId"`,
      );
    }
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP CONSTRAINT "CHK_agent_sessions_external_user"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_eaf899f6b701477b883c60a022"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP COLUMN "externalUserId"`);
    await queryRunner.query(`CREATE INDEX "IDX_29d6cab473b7b5aa405c37c28d" ON "agent_sessions" ("endUserId")`);
    await queryRunner.query(`CREATE INDEX "IDX_3110bd30043161aa88d4960337" ON "agent_sessions" ("appId", "endUserId")`);
    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD CONSTRAINT "CHK_agent_sessions_end_user" CHECK ("endUserId" IS NULL OR "appId" IS NOT NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD CONSTRAINT "FK_29d6cab473b7b5aa405c37c28df" FOREIGN KEY ("endUserId") REFERENCES "end_users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "CHK_memory_profiles_owner"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_0202f572dd89d85c34370c36cb5"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_app_user"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_agent"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP COLUMN "appId"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP COLUMN "externalUserId"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_agent" ON "memory_profiles" ("agentId") WHERE "userId" IS NULL AND "endUserId" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_end_user" ON "memory_profiles" ("agentId", "endUserId")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_b09085a6bedf657d1702b9ddee" ON "memory_profiles" ("endUserId")`);
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "CHK_memory_profiles_owner" CHECK (num_nonnulls("userId", "endUserId") <= 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_b09085a6bedf657d1702b9ddee3" FOREIGN KEY ("endUserId") REFERENCES "end_users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "usage_records" DROP COLUMN "externalUserId"`);
  }

  /** The end users' names are lost: the old columns only held ids. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "memory_profiles" ADD "appId" uuid`);
    for (const table of ["agent_sessions", "memory_profiles", "usage_records"]) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD "externalUserId" character varying(255)`);
    }
    await queryRunner.query(
      `UPDATE "agent_sessions" t SET "externalUserId" = e."externalId" FROM "end_users" e WHERE e."id" = t."endUserId"`,
    );
    await queryRunner.query(
      `UPDATE "usage_records" t SET "externalUserId" = e."externalId" FROM "end_users" e WHERE e."id" = t."endUserId"`,
    );
    await queryRunner.query(`ALTER TABLE "usage_records" DROP COLUMN "endUserId"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_b09085a6bedf657d1702b9ddee3"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "CHK_memory_profiles_owner"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b09085a6bedf657d1702b9ddee"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_end_user"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_agent"`);
    await queryRunner.query(
      `UPDATE "memory_profiles" t SET "appId" = e."appId", "externalUserId" = e."externalId" FROM "end_users" e WHERE e."id" = t."endUserId"`,
    );
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP COLUMN "endUserId"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_agent" ON "memory_profiles" ("agentId") WHERE "userId" IS NULL AND "appId" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_app_user" ON "memory_profiles" ("agentId", "appId", "externalUserId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "CHK_memory_profiles_owner" CHECK (num_nonnulls("userId", "appId") <= 1 AND ("appId" IS NULL) = ("externalUserId" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_0202f572dd89d85c34370c36cb5" FOREIGN KEY ("appId") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP CONSTRAINT "FK_29d6cab473b7b5aa405c37c28df"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP CONSTRAINT "CHK_agent_sessions_end_user"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_3110bd30043161aa88d4960337"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_29d6cab473b7b5aa405c37c28d"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP COLUMN "endUserId"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_eaf899f6b701477b883c60a022" ON "agent_sessions" ("appId", "externalUserId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD CONSTRAINT "CHK_agent_sessions_external_user" CHECK ("externalUserId" IS NULL OR "appId" IS NOT NULL)`,
    );
    await queryRunner.query(`DROP TABLE "end_users"`);
  }
}
