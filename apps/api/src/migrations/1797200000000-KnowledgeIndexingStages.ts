import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Indexing in two stages, extraction then embedding, with the chunks staged
 * in between. Documents left `processing` by the old single stage go back to
 * pending, the status that no longer exists.
 */
export class KnowledgeIndexingStages1797200000000 implements MigrationInterface {
  name = "KnowledgeIndexingStages1797200000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "knowledge_chunks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "documentId" uuid NOT NULL, "position" integer NOT NULL, "content" text NOT NULL, "heading" text, "page" integer, CONSTRAINT "PK_81af684d79d321813c41019a5cd" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_5bc9d5f407ed0e5ce7fa8be697" ON "knowledge_chunks" ("documentId", "position") `,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "FK_25808cd05336ffe2df9ce8ac832" FOREIGN KEY ("documentId") REFERENCES "knowledge_documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "FK_81d8f5f91acfeca1dc2349747b3" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`UPDATE "knowledge_documents" SET "status" = 'pending' WHERE "status" = 'processing'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "knowledge_documents" SET "status" = 'pending' WHERE "status" IN ('extracting', 'extracted', 'embedding')`,
    );
    await queryRunner.query(`DROP TABLE "knowledge_chunks"`);
  }
}
