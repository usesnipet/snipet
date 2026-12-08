import { MigrationInterface, QueryRunner } from "typeorm";

/** The tenant's plan, whose limits apply in the Cloud, and an index to count a tenant's runs this month. */
export class TenantPlan1796800000000 implements MigrationInterface {
  name = "TenantPlan1796800000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenants" ADD "plan" character varying(20) NOT NULL DEFAULT 'free'`);
    await queryRunner.query(`CREATE INDEX "IDX_agent_runs_tenant_created" ON "agent_runs" ("tenantId", "createdAt")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_agent_runs_tenant_created"`);
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "plan"`);
  }
}
