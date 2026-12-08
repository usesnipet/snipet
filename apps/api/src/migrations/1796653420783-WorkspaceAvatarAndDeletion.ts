import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * A workspace picture, and every tenantId keyed to its tenant, so deleting a tenant
 * deletes its rows (a refresh token only loses its tenant, and moves to the next one).
 */
export class WorkspaceAvatarAndDeletion1796653420783 implements MigrationInterface {
  name = "WorkspaceAvatarAndDeletion1796653420783";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenants" ADD "avatar" text`);
    await queryRunner.query(
      `ALTER TABLE "llm_connections" ADD CONSTRAINT "FK_bea1a312f82a246a43482e2c1a1" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_bases" ADD CONSTRAINT "FK_6f03fa1dc126caff79e035d44e6" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_sources" ADD CONSTRAINT "FK_cee07ed373d7a3bd311e8ac42a9" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "knowledge_documents" ADD CONSTRAINT "FK_cbd320a6153895647c951ab056c" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "plugin_connections" ADD CONSTRAINT "FK_cc63b74bd416d61570a4f98b289" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" ADD CONSTRAINT "FK_388079d7d4e52de7d14a939303a" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_llms" ADD CONSTRAINT "FK_528655bd538d0dfba6b234b2312" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_plugin_connections" ADD CONSTRAINT "FK_ce2835d2e1f16742b9670100d72" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "FK_9f8349f455cc6e36a8a2e51ef36" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "apps" ADD CONSTRAINT "FK_aab3bd46f392286de4a78c579f6" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_sessions" ADD CONSTRAINT "FK_933deb08a25f17ac972763a02b7" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "memory_profiles" ADD CONSTRAINT "FK_d24c6f865094a1fd6d0daa59b04" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_runs" ADD CONSTRAINT "FK_a0bb7d9a35a3432b266e4cde66c" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD CONSTRAINT "FK_64fc0529657ef9dbfaa75607b0c" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" ADD CONSTRAINT "FK_ef335e11835cd9836b83d7be7cd" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "api_keys" ADD CONSTRAINT "FK_2cd545077d6e6e8378b051cf1b7" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "settings" ADD CONSTRAINT "FK_1fa41192963d6275ba8952f02a9" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "usage_records" ADD CONSTRAINT "FK_88fb4ce77319ad67394471e6af5" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "usage_records" DROP CONSTRAINT "FK_88fb4ce77319ad67394471e6af5"`);
    await queryRunner.query(`ALTER TABLE "settings" DROP CONSTRAINT "FK_1fa41192963d6275ba8952f02a9"`);
    await queryRunner.query(`ALTER TABLE "api_keys" DROP CONSTRAINT "FK_2cd545077d6e6e8378b051cf1b7"`);
    await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP CONSTRAINT "FK_ef335e11835cd9836b83d7be7cd"`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP CONSTRAINT "FK_64fc0529657ef9dbfaa75607b0c"`);
    await queryRunner.query(`ALTER TABLE "agent_runs" DROP CONSTRAINT "FK_a0bb7d9a35a3432b266e4cde66c"`);
    await queryRunner.query(`ALTER TABLE "memory_profiles" DROP CONSTRAINT "FK_d24c6f865094a1fd6d0daa59b04"`);
    await queryRunner.query(`ALTER TABLE "agent_sessions" DROP CONSTRAINT "FK_933deb08a25f17ac972763a02b7"`);
    await queryRunner.query(`ALTER TABLE "apps" DROP CONSTRAINT "FK_aab3bd46f392286de4a78c579f6"`);
    await queryRunner.query(`ALTER TABLE "agent_knowledge_bases" DROP CONSTRAINT "FK_9f8349f455cc6e36a8a2e51ef36"`);
    await queryRunner.query(`ALTER TABLE "agent_plugin_connections" DROP CONSTRAINT "FK_ce2835d2e1f16742b9670100d72"`);
    await queryRunner.query(`ALTER TABLE "agent_llms" DROP CONSTRAINT "FK_528655bd538d0dfba6b234b2312"`);
    await queryRunner.query(`ALTER TABLE "agents" DROP CONSTRAINT "FK_388079d7d4e52de7d14a939303a"`);
    await queryRunner.query(`ALTER TABLE "plugin_connections" DROP CONSTRAINT "FK_cc63b74bd416d61570a4f98b289"`);
    await queryRunner.query(`ALTER TABLE "knowledge_documents" DROP CONSTRAINT "FK_cbd320a6153895647c951ab056c"`);
    await queryRunner.query(`ALTER TABLE "knowledge_sources" DROP CONSTRAINT "FK_cee07ed373d7a3bd311e8ac42a9"`);
    await queryRunner.query(`ALTER TABLE "knowledge_bases" DROP CONSTRAINT "FK_6f03fa1dc126caff79e035d44e6"`);
    await queryRunner.query(`ALTER TABLE "llm_connections" DROP CONSTRAINT "FK_bea1a312f82a246a43482e2c1a1"`);
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "avatar"`);
  }
}
