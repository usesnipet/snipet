import { MigrationInterface, QueryRunner } from "typeorm";

/** LLM connections the platform provides and pays for, and an index to sum a tenant's usage this month. */
export class ManagedLlmConnections1796900000000 implements MigrationInterface {
  name = "ManagedLlmConnections1796900000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "llm_connections" ADD "managed" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(
      `CREATE INDEX "IDX_usage_records_tenant_created" ON "usage_records" ("tenantId", "createdAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_usage_records_tenant_created"`);
    await queryRunner.query(`ALTER TABLE "llm_connections" DROP COLUMN "managed"`);
  }
}
