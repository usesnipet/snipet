import { MigrationInterface, QueryRunner } from "typeorm";

/** Chats answer several messages at once; AgentRunService keeps other sessions to one run at a time. */
export class ParallelChatRuns1797800000000 implements MigrationInterface {
  name = "ParallelChatRuns1797800000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_cc711b0a099a864d0225ce87f6"`);
  }

  /** Running runs are failed first, as a restart does: a chat may have several, which the index refuses. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "agent_runs" SET "status" = 'failed', "error" = 'interrupted by a server restart', "finishedAt" = now() WHERE "status" = 'running'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_cc711b0a099a864d0225ce87f6" ON "agent_runs" ("sessionId") WHERE "status" = 'running'`,
    );
  }
}
