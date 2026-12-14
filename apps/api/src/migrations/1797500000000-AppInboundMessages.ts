import { MigrationInterface, QueryRunner } from "typeorm";

/** Chat platform message ids already taken, so a redelivered message is answered once. */
export class AppInboundMessages1797500000000 implements MigrationInterface {
  name = "AppInboundMessages1797500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "app_inbound_messages" ("tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "appId" uuid NOT NULL, "providerMessageId" character varying(255) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_64839e927abb62fc9463041732b" PRIMARY KEY ("appId", "providerMessageId"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_9cbc82076ae29e8f00b1879668" ON "app_inbound_messages"  ("createdAt") `);
    await queryRunner.query(
      `ALTER TABLE "app_inbound_messages" ADD CONSTRAINT "FK_0581a14088b7d582c91abd8fa92" FOREIGN KEY ("appId") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_inbound_messages" ADD CONSTRAINT "FK_4dc7c5a8f9cf390d5716c583bef" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "app_inbound_messages" DROP CONSTRAINT "FK_4dc7c5a8f9cf390d5716c583bef"`);
    await queryRunner.query(`ALTER TABLE "app_inbound_messages" DROP CONSTRAINT "FK_0581a14088b7d582c91abd8fa92"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9cbc82076ae29e8f00b1879668"`);
    await queryRunner.query(`DROP TABLE "app_inbound_messages"`);
  }
}
