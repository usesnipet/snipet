import { MigrationInterface, QueryRunner } from "typeorm";

/** A knowledge document's size as its source lists it, so the worker can refuse a file too large before fetching it. */
export class KnowledgeDocumentSize1797100000000 implements MigrationInterface {
  name = "KnowledgeDocumentSize1797100000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" ADD "size" bigint`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "size"`);
  }
}
