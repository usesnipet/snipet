import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeDocumentSeenAt1795622180536 implements MigrationInterface {
  name = "KnowledgeDocumentSeenAt1795622180536";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" ADD "seenAt" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "seenAt"`);
  }
}
