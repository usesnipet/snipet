import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeSourceSyncRequestedAt1795788833118 implements MigrationInterface {
  name = "KnowledgeSourceSyncRequestedAt1795788833118";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_sources" ADD "syncRequestedAt" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP COLUMN "syncRequestedAt"`);
  }
}
