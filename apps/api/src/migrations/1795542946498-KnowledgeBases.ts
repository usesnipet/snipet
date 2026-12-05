import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeBases1795542946498 implements MigrationInterface {
  name = "KnowledgeBases1795542946498";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "knowledge_bases" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying(255) NOT NULL, "description" text NOT NULL DEFAULT '', "llmConnectionId" uuid NOT NULL, "embeddingModel" character varying(255) NOT NULL, "embeddingDimensions" integer, "dimensions" integer NOT NULL, CONSTRAINT "PK_b7da0ee578e15ebb6213465440d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "agent_knowledge_bases" ("agentId" uuid NOT NULL, "knowledgeBaseId" uuid NOT NULL, CONSTRAINT "PK_767934ff154c6264a1aff81bb50" PRIMARY KEY ("agentId", "knowledgeBaseId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "knowledge_sources" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "knowledgeBaseId" uuid NOT NULL, "name" character varying(255) NOT NULL, "driver" character varying(255) NOT NULL, "config" text NOT NULL, "enabled" boolean NOT NULL DEFAULT true, "cursor" text, "lastSyncedAt" TIMESTAMP WITH TIME ZONE, "lastSyncedError" text, CONSTRAINT "PK_d92b58df209366bc2a9cc542581" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "knowledge_documents" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "knowledgeBaseId" uuid NOT NULL, "sourceId" uuid NOT NULL, "externalId" text NOT NULL, "version" text NOT NULL, "title" text NOT NULL, "url" text, "mimeType" character varying(255), "status" character varying(20) NOT NULL DEFAULT 'pending', "error" text, "attempts" integer NOT NULL DEFAULT '0', "indexedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_402a3c43fb263aa5289670e4e21" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6b7d86e8994be1ff3ba76cbcb0" ON "knowledge_documents"  ("knowledgeBaseId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b0323385b402578055fea4bcb3" ON "knowledge_documents"  ("status", "updatedAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e35dd2d95c0bb1c52b648a9ed9" ON "knowledge_documents"  ("sourceId", "externalId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_bases" ADD CONSTRAINT "FK_98f01e77c44a8bb0d93c72204c5" FOREIGN KEY ("llmConnectionId") REFERENCES "llm_connections"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "FK_905e24995c104472abd36e41013" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "FK_d7dd7235afa9854de6bc90dbed5" FOREIGN KEY ("knowledgeBaseId") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_sources" ADD CONSTRAINT "FK_e5119b0e4a4dc9ef658f8f16d3d" FOREIGN KEY ("knowledgeBaseId") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_documents" ADD CONSTRAINT "FK_6b7d86e8994be1ff3ba76cbcb0c" FOREIGN KEY ("knowledgeBaseId") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_documents" ADD CONSTRAINT "FK_50aa76b93952b496b935af05d73" FOREIGN KEY ("sourceId") REFERENCES "knowledge_sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP CONSTRAINT "FK_50aa76b93952b496b935af05d73"`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP CONSTRAINT "FK_6b7d86e8994be1ff3ba76cbcb0c"`);
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP CONSTRAINT "FK_e5119b0e4a4dc9ef658f8f16d3d"`);
    await queryRunner.query(`ALTER TABLE "agent_knowledge_bases" DROP CONSTRAINT "FK_d7dd7235afa9854de6bc90dbed5"`);
    await queryRunner.query(`ALTER TABLE "agent_knowledge_bases" DROP CONSTRAINT "FK_905e24995c104472abd36e41013"`);
    await queryRunner.query(`ALTER TABLE "knowledge_bases" DROP CONSTRAINT "FK_98f01e77c44a8bb0d93c72204c5"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e35dd2d95c0bb1c52b648a9ed9"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b0323385b402578055fea4bcb3"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_6b7d86e8994be1ff3ba76cbcb0"`);
    await queryRunner.query(`DROP TABLE "knowledge_documents"`);
    await queryRunner.query(`DROP TABLE "knowledge_sources"`);
    await queryRunner.query(`DROP TABLE "agent_knowledge_bases"`);
    await queryRunner.query(`DROP TABLE "knowledge_bases"`);
  }
}
