import { MigrationInterface, QueryRunner } from "typeorm";

/** The tables whose rows have both createdAt and updatedAt. */
const TABLES = [
  "agent_plugin_connections",
  "agent_runs",
  "agent_sessions",
  "agents",
  "api_keys",
  "apps",
  "knowledge_bases",
  "knowledge_documents",
  "knowledge_sources",
  "llm_connections",
  "memory_profiles",
  "plugin_connections",
  "settings",
  "tenant_invites",
  "tenant_members",
  "tenants",
  "users",
];

/** The tables whose rows are never updated, so they only have createdAt. */
const APPEND_ONLY_TABLES = ["agent_messages", "usage_records"];

/**
 * createdAt and updatedAt become timestamptz. There is no USING on purpose: now() filled
 * them in the session's time zone, and the default cast reads them back in that same zone.
 */
export class TimestampsWithTimeZone1797000000000 implements MigrationInterface {
  name = "TimestampsWithTimeZone1797000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.changeType(queryRunner, "TIMESTAMP WITH TIME ZONE");
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.changeType(queryRunner, "TIMESTAMP");
  }

  /** One ALTER TABLE per table, so each is rewritten at most once. */
  private async changeType(queryRunner: QueryRunner, type: string): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "createdAt" TYPE ${type}, ALTER COLUMN "updatedAt" TYPE ${type}`,
      );
    }
    for (const table of APPEND_ONLY_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "createdAt" TYPE ${type}`);
    }
  }
}
