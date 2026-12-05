import { MigrationInterface, QueryRunner } from "typeorm";

export class MemoryProfiles1795447886117 implements MigrationInterface {
  name = "MemoryProfiles1795447886117";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "memory_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "agentId" uuid NOT NULL, "userId" uuid, "appId" uuid, "externalUserId" character varying(255), "content" text NOT NULL, CONSTRAINT "CHK_memory_profiles_owner" CHECK (num_nonnulls("userId", "appId") <= 1 AND ("appId" IS NULL) = ("externalUserId" IS NULL)), CONSTRAINT "PK_9e60d1b4abe83223853d0695725" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_app_user" ON "memory_profiles"  ("agentId", "appId", "externalUserId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_user" ON "memory_profiles"  ("agentId", "userId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_memory_profiles_agent" ON "memory_profiles"  ("agentId") WHERE "userId" IS NULL AND "appId" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_c9dd3d8e5754825156a02186573" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_23ff2a0162f5227b279f5242abd" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_0202f572dd89d85c34370c36cb5" FOREIGN KEY ("appId") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_0202f572dd89d85c34370c36cb5"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_23ff2a0162f5227b279f5242abd"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_c9dd3d8e5754825156a02186573"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_agent"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_user"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_memory_profiles_app_user"`);
    await queryRunner.query(`DROP TABLE "memory_profiles"`);
  }
}
