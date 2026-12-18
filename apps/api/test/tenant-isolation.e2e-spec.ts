import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Role } from "@snipet/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { DataSource } from "typeorm";

import type { AuthResponse } from "@snipet/shared";
import type { App as HttpApp } from "supertest/types.js";

const { ApiModule } = await import("../src/roots/api.module.js");
const { AppContext } = await import("../src/common/context/app-context.js");
const { UserService } = await import("../src/modules/user/user.service.js");
const { TenantMemberEntity } = await import("../src/modules/tenant/tenant-member.entity.js");
const { AppEntity } = await import("../src/modules/app/app.entity.js");
const { TenantEntity } = await import("../src/modules/tenant/tenant.entity.js");

/**
 * Two tenants: everything tenant A creates is invisible to tenant B. Reads,
 * updates and deletes of A's ids are 404s for B, B's lists leave them out, and
 * B can't point its own rows at them.
 */
describe("Tenant isolation (e2e)", () => {
  let app: INestApplication<HttpApp>;
  let dataSource: DataSource;
  const http = () => request(app.getHttpServer());
  const tenantB = randomUUID();
  const userB = `tenant-b-${randomUUID().slice(0, 8)}`;
  let authA: string;
  let authB: string;
  /** Tenant A's rows, by route. */
  const ownedByA: Record<string, string> = {};

  const login = async (username: string, password: string) => {
    const res = await http().post("/api/auth/login").send({ username, password }).expect(200);
    return `Bearer ${(res.body as AuthResponse).accessToken}`;
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [ApiModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
    dataSource = app.get(DataSource);

    await dataSource.getRepository(TenantEntity).insert({ id: tenantB, name: "Tenant B" });
    const ctxB = AppContext.create("e2e:tenant-b").withTenant(tenantB);
    // Past the members service, which refuses to create users when a license in the env makes the API multi-tenant.
    const user = await app
      .get(UserService)
      .create(ctxB, { username: userB, name: "Tenant B", password: "tenant-b-password" });
    await dataSource.getRepository(TenantMemberEntity).insert({ tenantId: tenantB, userId: user.id, role: Role.Admin });

    authA = await login(process.env.ROOT_USERNAME!, process.env.ROOT_PASSWORD!);
    authB = await login(userB, "tenant-b-password");

    const create = async (route: string, body: object) => {
      const res = await http().post(`/api/${route}`).set("Authorization", authA).send(body).expect(201);
      ownedByA[route] = (res.body as { id: string }).id;
    };
    await create("llm-connections", { name: "A's LLM", llmKey: "ollama", config: { baseUrl: "http://127.0.0.1:1" } });
    await create("agents", { name: "A's agent", llms: [{ model: "m", connectionId: ownedByA["llm-connections"] }] });
    await create("apps", { name: "A's app", appKey: "web", agentId: ownedByA.agents });
    await create("api-keys", { appId: ownedByA.apps, name: "A's key" });
    const members = await http().get("/api/members").set("Authorization", authA).expect(200);
    ownedByA.members = (members.body as { data: { id: string }[] }).data[0].id;
  });

  afterAll(async () => {
    for (const route of ["agents", "llm-connections", "api-keys", "apps"]) {
      if (ownedByA[route]) await http().delete(`/api/${route}/${ownedByA[route]}`).set("Authorization", authA);
    }
    await dataSource.query(`DELETE FROM users WHERE username = $1`, [userB]);
    await dataSource.getRepository(TenantEntity).delete(tenantB);
    await app.close();
  });

  it.each(["apps", "api-keys", "llm-connections", "agents", "members"])(
    "B can't read, change or delete A's %s",
    async (route) => {
      const id = ownedByA[route];
      await http().get(`/api/${route}/${id}`).set("Authorization", authB).expect(404);
      await http().put(`/api/${route}/${id}`).set("Authorization", authB).send({}).expect(404);
      await http().delete(`/api/${route}/${id}`).set("Authorization", authB).expect(404);

      const list = await http().get(`/api/${route}`).set("Authorization", authB).expect(200);
      const ids = (list.body as { data: { id: string }[] }).data.map((row) => row.id);
      expect(ids).not.toContain(id);

      // Still there for A.
      await http().get(`/api/${route}/${id}`).set("Authorization", authA).expect(200);
    },
  );

  it("B can't point its rows at A's", async () => {
    await http()
      .post("/api/apps")
      .set("Authorization", authB)
      .send({ name: "B's app on A's agent", appKey: "web", agentId: ownedByA.agents })
      .expect(404);
    await http()
      .post("/api/api-keys")
      .set("Authorization", authB)
      .send({ appId: ownedByA.apps, name: "B's key on A's app" })
      .expect(404);
    await http()
      .post("/api/agents")
      .set("Authorization", authB)
      .send({ name: "B's agent", llms: [{ model: "m", connectionId: ownedByA["llm-connections"] }] })
      .expect(404);
  });

  it("a save with A's id doesn't take A's row over", async () => {
    const ctxB = AppContext.create("e2e:tenant-b").withTenant(tenantB);
    const apps = ctxB.scopeRepository(dataSource.getRepository(AppEntity));
    await expect(apps.save({ id: ownedByA.apps, name: "taken" })).rejects.toThrow("App not found");
    const row = await dataSource.getRepository(AppEntity).findOneByOrFail({ id: ownedByA.apps });
    expect(row).toMatchObject({ name: "A's app" });
    expect(row.tenantId).not.toBe(tenantB);
  });

  it("a context without a tenant fails closed", () => {
    expect(() => AppContext.create("e2e:none").scopeRepository(dataSource.getRepository(AppEntity))).toThrow(
      "no tenant in context",
    );
  });
});
