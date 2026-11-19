import { MigrationInterface, QueryRunner } from "typeorm";

export class SessionMemoryCursor1795000000000 implements MigrationInterface {
  name = "SessionMemoryCursor1795000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_sessions" ADD "memoryCursor" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(
      `UPDATE "agent_sessions" s SET "memoryCursor" = m."lastId"
       FROM (SELECT "sessionId", max(id) AS "lastId" FROM "agent_messages" GROUP BY "sessionId") m
       WHERE m."sessionId" = s.id`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP COLUMN "memoryCursor"`);
  }
}
