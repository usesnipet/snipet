import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeSourceStatus1795807382877 implements MigrationInterface {
  name = "KnowledgeSourceStatus1795807382877";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Every source starts pending, so the worker syncs each once after the deploy.
    await queryRunner.query(
      `ALTER TABLE "knowledge_sources" ADD "status" character varying(20) NOT NULL DEFAULT 'pending'`,
    );
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP COLUMN "cursor"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_sources" ADD "cursor" text`);
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP COLUMN "status"`);
  }
}
