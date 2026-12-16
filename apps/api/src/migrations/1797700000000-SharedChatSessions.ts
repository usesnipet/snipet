import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * A chat platform's chat owns its session, shared by whoever writes in it, so
 * the author moves to each message. Messages so far were written by their
 * session's one owner.
 */
export class SharedChatSessions1797700000000 implements MigrationInterface {
  name = "SharedChatSessions1797700000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_sessions" ADD "chatId" character varying(255)`);
    await queryRunner.query(`ALTER TABLE "agent_messages" ADD "userId" uuid`);
    await queryRunner.query(`ALTER TABLE "agent_messages" ADD "endUserId" uuid`);
    await queryRunner.query(
      `UPDATE "agent_messages" m SET "userId" = s."userId", "endUserId" = s."endUserId" FROM "agent_sessions" s WHERE s."id" = m."sessionId" AND m."role" = 'user'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_agent_sessions_chat" ON "agent_sessions" ("appId", "agentId", "chatId") WHERE "chatId" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD CONSTRAINT "CHK_agent_sessions_chat" CHECK ("chatId" IS NULL OR ("appId" IS NOT NULL AND "endUserId" IS NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_695ca1e3cac826488c59f1650a" ON "agent_messages" ("userId")`);
    await queryRunner.query(`CREATE INDEX "IDX_3dcce980a1f3c2f7b7e601a6c1" ON "agent_messages" ("endUserId")`);
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD CONSTRAINT "CHK_agent_messages_author" CHECK (num_nonnulls("userId", "endUserId") <= 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD CONSTRAINT "FK_695ca1e3cac826488c59f1650a9" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD CONSTRAINT "FK_3dcce980a1f3c2f7b7e601a6c1c" FOREIGN KEY ("endUserId") REFERENCES "end_users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  /** Chats' sessions are left as the app's own: the old columns had nowhere to say more. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP CONSTRAINT "FK_3dcce980a1f3c2f7b7e601a6c1c"`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP CONSTRAINT "FK_695ca1e3cac826488c59f1650a9"`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP CONSTRAINT "CHK_agent_messages_author"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_3dcce980a1f3c2f7b7e601a6c1"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_695ca1e3cac826488c59f1650a"`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP COLUMN "endUserId"`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP COLUMN "userId"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP CONSTRAINT "CHK_agent_sessions_chat"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_agent_sessions_chat"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP COLUMN "chatId"`);
  }
}
