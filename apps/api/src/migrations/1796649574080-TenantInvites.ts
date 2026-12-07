import { MigrationInterface, QueryRunner } from "typeorm";

/** Pending tenant invites (Enterprise): the emailed token names one, so deleting it revokes the link. */
export class TenantInvites1796649574080 implements MigrationInterface {
  name = "TenantInvites1796649574080";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tenant_invites" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "email" character varying(255) NOT NULL, "role" character varying(32) NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "UQ_tenant_invites_tenant_email" UNIQUE ("tenantId", "email"), CONSTRAINT "PK_7b0158289d46a1e8a8033bbe882" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_invites" ADD CONSTRAINT "FK_202df373f9d2a2ee5e2c6aa1d56" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenant_invites" DROP CONSTRAINT "FK_202df373f9d2a2ee5e2c6aa1d56"`);
    await queryRunner.query(`DROP TABLE "tenant_invites"`);
  }
}
