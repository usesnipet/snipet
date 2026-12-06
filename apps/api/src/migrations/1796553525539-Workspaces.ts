import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Workspaces. Users stay global and join workspaces through tenant_members,
 * which takes over their role; every other table gets a tenantId. Existing
 * installs become the default workspace, with every user a member in their
 * current role, so nothing changes for them.
 */
export class Workspaces1796553525539 implements MigrationInterface {
  name = "Workspaces1796553525539";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tenants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying(255) NOT NULL, CONSTRAINT "PK_53be67a04681c66b87ee27c9321" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `INSERT INTO "tenants" ("id", "name") VALUES ('00000000-0000-0000-0000-000000000000', 'Default')`,
    );

    await queryRunner.query(
      `CREATE TABLE "tenant_members" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "userId" uuid NOT NULL, "role" character varying(32) NOT NULL, CONSTRAINT "UQ_tenant_members_tenant_user" UNIQUE ("tenantId", "userId"), CONSTRAINT "PK_f698fea03ae8f690b936971aa99" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_18db89630cb892798b16489405" ON "tenant_members" ("userId")`);
    await queryRunner.query(
      `ALTER TABLE "tenant_members" ADD CONSTRAINT "FK_6f2c5be66eb1fc1d1f96abce117" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_members" ADD CONSTRAINT "FK_18db89630cb892798b164894052" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    // The role moves from the user to their membership of the default workspace.
    await queryRunner.query(`INSERT INTO "tenant_members" ("userId", "role") SELECT "id", "role" FROM "users"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "role"`);

    await queryRunner.query(`ALTER TABLE "users" ADD "email" character varying(255)`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email")`);
    await queryRunner.query(`ALTER TABLE "users" ADD "emailVerifiedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD "tenantId" uuid`);

    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "apps" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "api_keys" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "settings" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "usage_records" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "llm_connections" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_bases" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_sources" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_documents" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "plugin_connections" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_llms" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_plugin_connections" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_knowledge_bases" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_runs" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'`,
    );
    // Setting keys are unique per workspace.
    await queryRunner.query(`ALTER TABLE "settings" DROP CONSTRAINT "UQ_c8639b7626fa94ba8265628f214"`);
    await queryRunner.query(
      `ALTER TABLE "settings" ADD CONSTRAINT "UQ_settings_tenant_key" UNIQUE ("tenantId", "key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "settings" DROP CONSTRAINT "UQ_settings_tenant_key"`);
    await queryRunner.query(`ALTER TABLE "settings" ADD CONSTRAINT "UQ_c8639b7626fa94ba8265628f214" UNIQUE ("key")`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agent_runs" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agent_knowledge_bases" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agent_plugin_connections" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agent_llms" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agents" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "plugin_connections" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "knowledge_bases" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "llm_connections" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "usage_records" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "api_keys" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "apps" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP COLUMN "tenantId"`);

    await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP COLUMN "tenantId"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "emailVerifiedAt"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "email"`);

    // Back to one role per user: the one in the default workspace.
    await queryRunner.query(`ALTER TABLE "users" ADD "role" character varying(32) NOT NULL DEFAULT 'user'`);
    await queryRunner.query(
      `UPDATE "users" SET "role" = "member"."role" FROM "tenant_members" "member" WHERE "member"."userId" = "users"."id" AND "member"."tenantId" = '00000000-0000-0000-0000-000000000000'`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT`);
    await queryRunner.query(`DROP TABLE "tenant_members"`);
    await queryRunner.query(`DROP TABLE "tenants"`);
  }
}
