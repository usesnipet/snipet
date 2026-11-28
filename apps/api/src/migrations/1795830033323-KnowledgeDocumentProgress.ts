import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeDocumentProgress1795830033323 implements MigrationInterface {
  name = "KnowledgeDocumentProgress1795830033323";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" ADD "chunksTotal" integer`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" ADD "chunksEmbedded" integer NOT NULL DEFAULT 0`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "chunksEmbedded"`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "chunksTotal"`);
  }
}
