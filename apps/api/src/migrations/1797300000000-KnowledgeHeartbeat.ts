import { MigrationInterface, QueryRunner } from "typeorm";

/** When a worker last marked a syncing source or a document it indexes as still held, to tell those of a dead worker. */
export class KnowledgeHeartbeat1797300000000 implements MigrationInterface {
  name = "KnowledgeHeartbeat1797300000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_sources" ADD "heartbeatAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" ADD "heartbeatAt" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP COLUMN "heartbeatAt"`);
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP COLUMN "heartbeatAt"`);
  }
}
