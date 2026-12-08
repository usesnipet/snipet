import { MigrationInterface, QueryRunner } from "typeorm";

/** The root role: each tenant's oldest admin becomes its root, and the database keeps one root per tenant. */
export class RootRole1796700000000 implements MigrationInterface {
  name = "RootRole1796700000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "tenant_members" SET "role" = 'root' WHERE "id" IN (
        SELECT DISTINCT ON ("tenantId") "id" FROM "tenant_members" WHERE "role" = 'admin' ORDER BY "tenantId", "createdAt"
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tenant_members_tenant_root" ON "tenant_members" ("tenantId") WHERE "role" = 'root'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_tenant_members_tenant_root"`);
    await queryRunner.query(`UPDATE "tenant_members" SET "role" = 'admin' WHERE "role" = 'root'`);
    await queryRunner.query(`UPDATE "tenant_members" SET "role" = 'user' WHERE "role" = 'maintainer'`);
  }
}
