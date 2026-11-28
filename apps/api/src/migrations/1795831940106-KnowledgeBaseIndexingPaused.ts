import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeBaseIndexingPaused1795831940106 implements MigrationInterface {
  name = "KnowledgeBaseIndexingPaused1795831940106";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_bases" ADD "indexingPaused" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_bases" DROP COLUMN "indexingPaused"`);
  }
}
