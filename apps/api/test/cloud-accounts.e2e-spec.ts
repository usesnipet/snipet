import { jest } from "@jest/globals";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { DataSource } from "typeorm";

import type { AuthResponse, TenantMember } from "@snipet/shared";
import type { App as HttpApp } from "supertest/types.js";

// Runs against DATABASE_URL: use a dedicated database. Enterprise on, so tenants are many.
process.env.EE_LICENSE_KEY = "e2e";
process.env.ROOT_PASSWORD ||= "e2e-root-password";
const { ApiModule } = await import("../src/roots/api.module.js");
const { MailService } = await import("../src/ee/mail/mail.service.js");

/** Signup, verification, onboarding, invites and switching tenants, as the cloud runs them. */
describe("Cloud accounts (e2e)", () => {
  let app: INestApplication<HttpApp>;
  const http = () => request(app.getHttpServer());
  const run = randomUUID().slice(0, 8);
  const alice = { username: `alice-${run}`, email: `alice-${run}@example.com`, name: "Alice", password: "alice-pass" };
  const bob = { username: `bob-${run}`, email: `bob-${run}@example.com`, name: "Bob", password: "bob-pass-1" };
  /** The last link emailed to each address. */
  const links = new Map<string, string>();
  const tokenSentTo = (email: string) => new URL(links.get(email)!).searchParams.get("token")!;
  const tenantIds: string[] = [];

  const login = (username: string, password: string) => http().post("/api/auth/login").send({ username, password });
  const as = (auth: AuthResponse) => `Bearer ${auth.accessToken}`;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [ApiModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
    jest.spyOn(app.get(MailService), "send").mockImplementation((mail: { to: string; text: string }) => {
      links.set(mail.to, /https?:\/\/\S+/.exec(mail.text)![0]);
      return Promise.resolve();
    });
  });

  afterAll(async () => {
    const dataSource = app.get(DataSource);
    await dataSource.query(`DELETE FROM users WHERE username LIKE $1`, [`%-${run}`]);
    if (tenantIds.length) await dataSource.query(`DELETE FROM tenants WHERE id = ANY($1)`, [tenantIds]);
    await app.close();
  });

  let aliceAuth: AuthResponse;
  let bobAuth: AuthResponse;

  it("signs up, and signs in only once the email is verified", async () => {
    await http()
      .get("/api/system/info")
      .expect(200, /"multiTenant":true/);
    await http().post("/api/auth/signup").send(alice).expect(204);
    await login(alice.email, alice.password).expect(403);

    await http().post("/api/auth/verify-email").send({ token: "forged" }).expect(400);
    await http()
      .post("/api/auth/verify-email")
      .send({ token: tokenSentTo(alice.email) })
      .expect(204);

    aliceAuth = (await login(alice.email.toUpperCase(), alice.password).expect(200)).body as AuthResponse;
    expect(aliceAuth.member).toBeNull();
  });

  it("outside any tenant, only account routes answer", async () => {
    await http().get("/api/agents").set("Authorization", as(aliceAuth)).expect(403);
    const me = await http().get("/api/auth/me").set("Authorization", as(aliceAuth)).expect(200);
    expect(me.body).toMatchObject({ user: { username: alice.username }, member: null });
    await http().get("/api/tenants").set("Authorization", as(aliceAuth)).expect(200, []);
  });

  it("creates a tenant and works in it as its admin", async () => {
    const res = await http().post("/api/tenants").set("Authorization", as(aliceAuth)).send({ name: "Alice Co" });
    aliceAuth = res.body as AuthResponse;
    expect(res.status).toBe(201);
    expect(aliceAuth.member).toMatchObject({ role: "admin", tenant: { name: "Alice Co" } });
    tenantIds.push(aliceAuth.member!.tenantId);
    await http().get("/api/agents").set("Authorization", as(aliceAuth)).expect(200);
  });

  it("an invite lets a new user sign up straight into the tenant", async () => {
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", as(aliceAuth))
      .send({ email: bob.email, role: "user" })
      .expect(204);
    const inviteToken = tokenSentTo(bob.email);
    // A link token is no access token.
    await http().get("/api/auth/me").set("Authorization", `Bearer ${inviteToken}`).expect(401);

    await http()
      .post("/api/auth/signup")
      .send({ ...bob, email: `other-${run}@example.com`, inviteToken })
      .expect(400);
    await http()
      .post("/api/auth/signup")
      .send({ ...bob, inviteToken })
      .expect(204);
    bobAuth = (await login(bob.username, bob.password).expect(200)).body as AuthResponse;
    expect(bobAuth.member).toMatchObject({ role: "user", tenantId: aliceAuth.member!.tenantId });
    await http().post("/api/tenants/invites").set("Authorization", as(bobAuth)).send(alice).expect(403);
  });

  it("an invite only joins the user it was sent to", async () => {
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", as(aliceAuth))
      .send({ email: `carol-${run}@example.com`, role: "admin" })
      .expect(204);
    await http()
      .post("/api/tenants/invites/accept")
      .set("Authorization", as(bobAuth))
      .send({ token: tokenSentTo(`carol-${run}@example.com`) })
      .expect(403);
  });

  it("switches between the user's tenants, and not into others", async () => {
    const own = await http()
      .post("/api/tenants")
      .set("Authorization", as(bobAuth))
      .send({ name: "Bob Co" })
      .expect(201);
    tenantIds.push((own.body as AuthResponse).member!.tenantId);
    const mine = await http().get("/api/tenants").set("Authorization", as(bobAuth)).expect(200);
    expect((mine.body as TenantMember[]).map((member) => member.tenant?.name).sort()).toEqual(["Alice Co", "Bob Co"]);

    const back = await http()
      .post(`/api/tenants/${aliceAuth.member!.tenantId}/session`)
      .set("Authorization", as(bobAuth))
      .expect(200);
    expect((back.body as AuthResponse).member).toMatchObject({ tenantId: aliceAuth.member!.tenantId });
    await http().post(`/api/tenants/${randomUUID()}/session`).set("Authorization", as(bobAuth)).expect(403);
  });

  it("admins manage memberships, not accounts, and keep one admin", async () => {
    const auth = as(aliceAuth);
    const list = await http().get("/api/members").set("Authorization", auth).expect(200);
    const members = (list.body as { data: TenantMember[] }).data;
    const bobMember = members.find((member) => member.userId === bobAuth.user.id)!;
    const aliceMember = members.find((member) => member.userId === aliceAuth.user.id)!;

    await http()
      .post("/api/members")
      .set("Authorization", auth)
      .send({ ...bob, role: "user" })
      .expect(403);
    await http().put(`/api/members/${bobMember.id}`).set("Authorization", auth).send({ name: "Robert" }).expect(403);
    await http().delete(`/api/members/${aliceMember.id}`).set("Authorization", auth).expect(403);
    await http().delete(`/api/tenants/${aliceAuth.member!.tenantId}/membership`).set("Authorization", auth).expect(403);

    // Removing Bob from Alice Co leaves his account, and his own tenant.
    await http().delete(`/api/members/${bobMember.id}`).set("Authorization", auth).expect(204);
    const again = (await login(bob.username, bob.password).expect(200)).body as AuthResponse;
    expect(again.member).toMatchObject({ tenant: { name: "Bob Co" } });
  });
});
