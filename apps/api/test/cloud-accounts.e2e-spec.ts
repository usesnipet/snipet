import { jest } from "@jest/globals";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { DataSource } from "typeorm";

import type { AuthResponse, TenantMember } from "@snipet/shared";
import type { App as HttpApp } from "supertest/types.js";

// Enterprise on, so tenants are many.
process.env.EE_LICENSE_KEY = "e2e";
const { ApiModule } = await import("../src/roots/api.module.js");
const { MailService } = await import("../src/infra/mail/mail.service.js");
const { LicenseService } = await import("../src/ee/license/license.service.js");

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
    const moduleFixture = await Test.createTestingModule({ imports: [ApiModule] })
      // The e2e key isn't a signed license: skip the boot check.
      .overrideProvider(LicenseService)
      .useValue({})
      .compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
    jest.spyOn(app.get(MailService), "send").mockImplementation((_ctx, to, _template, { link }) => {
      links.set(to, link);
      return Promise.resolve();
    });
  });

  afterAll(async () => {
    const dataSource = app.get(DataSource);
    await dataSource.query(`DELETE FROM users WHERE username LIKE $1`, [`%-${run}`]);
    if (tenantIds.length) await dataSource.query(`DELETE FROM tenants WHERE id = ANY($1)`, [tenantIds]);
    await app.close();
    // Suites can share a worker: the next one must start without the license.
    delete process.env.EE_LICENSE_KEY;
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

  it("creates a tenant and works in it as its root", async () => {
    const res = await http().post("/api/tenants").set("Authorization", as(aliceAuth)).send({ name: "Alice Co" });
    aliceAuth = res.body as AuthResponse;
    expect(res.status).toBe(201);
    expect(aliceAuth.member).toMatchObject({ role: "root", tenant: { name: "Alice Co" } });
    tenantIds.push(aliceAuth.member!.tenantId);
    await http().get("/api/agents").set("Authorization", as(aliceAuth)).expect(200);
    // The tests below invite more people than the free plan seats.
    await app.get(DataSource).query(`UPDATE tenants SET plan = 'pro' WHERE id = $1`, [aliceAuth.member!.tenantId]);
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

  it("admins manage memberships, not accounts, and nobody removes the root", async () => {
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

  it("lists pending invites, and a revoked or replaced one stops working", async () => {
    const auth = as(aliceAuth);
    const dave = `dave-${run}@example.com`;
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", auth)
      .send({ email: dave, role: "user" })
      .expect(204);
    const first = tokenSentTo(dave);
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", auth)
      .send({ email: dave, role: "admin" })
      .expect(204);
    const second = tokenSentTo(dave);

    const list = await http().get("/api/tenants/invites").set("Authorization", auth).expect(200);
    const pending = (list.body as { id: string; email: string; role: string }[]).filter((row) => row.email === dave);
    expect(pending).toMatchObject([{ role: "admin" }]);

    // The replaced invite's link is dead; the revoked one's too.
    const signup = { name: "Dave", username: `dave-${run}`, email: dave, password: "dave-pass-1" };
    await http()
      .post("/api/auth/signup")
      .send({ ...signup, inviteToken: first })
      .expect(400);
    await http().delete(`/api/tenants/invites/${pending[0].id}`).set("Authorization", auth).expect(204);
    await http()
      .post("/api/auth/signup")
      .send({ ...signup, inviteToken: second })
      .expect(400);
    await http().get("/api/tenants/invites").set("Authorization", as(bobAuth)).expect(403);
  });

  it("resets a forgotten password once, signing out every session", async () => {
    await http()
      .post("/api/auth/forgot-password")
      .send({ login: `nobody-${run}` })
      .expect(204);
    await http().post("/api/auth/forgot-password").send({ login: alice.email }).expect(204);
    const token = tokenSentTo(alice.email);

    await http().post("/api/auth/reset-password").send({ token, password: "alice-new-pass" }).expect(204);
    await http().post("/api/auth/reset-password").send({ token, password: "alice-other-pass" }).expect(400);
    await http().post("/api/auth/refresh").send({ refreshToken: aliceAuth.refreshToken }).expect(401);
    await login(alice.email, alice.password).expect(401);
    aliceAuth = (await login(alice.email, "alice-new-pass").expect(200)).body as AuthResponse;
    alice.password = "alice-new-pass";
  });

  it("changes the email once the new address confirms it", async () => {
    const newEmail = `alice-new-${run}@example.com`;
    const auth = as(aliceAuth);
    await http()
      .post("/api/auth/me/email")
      .set("Authorization", auth)
      .send({ email: newEmail, currentPassword: "wrong" })
      .expect(401);
    await http()
      .post("/api/auth/me/email")
      .set("Authorization", auth)
      .send({ email: bob.email, currentPassword: alice.password })
      .expect(409);
    await http()
      .post("/api/auth/me/email")
      .set("Authorization", auth)
      .send({ email: newEmail, currentPassword: alice.password })
      .expect(204);
    // Nothing changes until the link is opened.
    await login(alice.email, alice.password).expect(200);

    const token = tokenSentTo(newEmail);
    await http().post("/api/auth/verify-email").send({ token }).expect(204);
    await login(newEmail, alice.password).expect(200);
    await login(alice.email, alice.password).expect(401);
    // The link applied once; the old address is gone, so it can't apply again.
    await http().post("/api/auth/verify-email").send({ token }).expect(400);
  });

  it("ranks roles: maintainers build, admins manage members, the root owns the workspace", async () => {
    const tenantId = aliceAuth.member!.tenantId;

    const erin = { name: "Erin", username: `erin-${run}`, email: `erin-${run}@example.com`, password: "erin-pass-1" };
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", as(aliceAuth))
      .send({ email: erin.email, role: "maintainer" })
      .expect(204);
    await http()
      .post("/api/tenants/invites")
      .set("Authorization", as(aliceAuth))
      .send({ email: erin.email, role: "root" })
      .expect(400);
    await http()
      .post("/api/auth/signup")
      .send({ ...erin, inviteToken: tokenSentTo(erin.email) })
      .expect(204);
    let erinAuth = (await login(erin.username, erin.password).expect(200)).body as AuthResponse;
    await http().get("/api/agents").set("Authorization", as(erinAuth)).expect(200);
    await http().get("/api/members").set("Authorization", as(erinAuth)).expect(403);

    const list = await http().get("/api/members").set("Authorization", as(aliceAuth)).expect(200);
    const members = (list.body as { data: TenantMember[] }).data;
    const erinMember = members.find((member) => member.userId === erinAuth.user.id)!;
    const aliceMember = members.find((member) => member.userId === aliceAuth.user.id)!;
    await http()
      .put(`/api/members/${erinMember.id}`)
      .set("Authorization", as(aliceAuth))
      .send({ role: "admin" })
      .expect(204);
    erinAuth = (await login(erin.username, erin.password).expect(200)).body as AuthResponse;

    // An admin renames the workspace, but neither deletes it nor touches the root.
    await http()
      .put(`/api/tenants/${tenantId}`)
      .set("Authorization", as(erinAuth))
      .send({ name: "Alice Co" })
      .expect(200);
    await http().delete(`/api/tenants/${tenantId}`).set("Authorization", as(erinAuth)).expect(403);
    await http()
      .put(`/api/members/${aliceMember.id}`)
      .set("Authorization", as(erinAuth))
      .send({ role: "user" })
      .expect(403);
    await http().post(`/api/members/${aliceMember.id}/transfer-root`).set("Authorization", as(erinAuth)).expect(403);

    // The root can't leave; once Alice hands the workspace to Erin, she's an admin and can.
    await http().delete(`/api/tenants/${tenantId}/membership`).set("Authorization", as(aliceAuth)).expect(403);
    await http().post(`/api/members/${erinMember.id}/transfer-root`).set("Authorization", as(aliceAuth)).expect(204);
    await http().delete(`/api/tenants/${tenantId}`).set("Authorization", as(aliceAuth)).expect(403);
    await http().delete(`/api/tenants/${tenantId}/membership`).set("Authorization", as(aliceAuth)).expect(204);
    const mine = await http().get("/api/tenants").set("Authorization", as(erinAuth)).expect(200);
    expect(mine.body).toMatchObject([{ tenantId, role: "root" }]);
  });

  it("holds a new tenant to the free plan's limits, and lifts them on another plan", async () => {
    const signedIn = (await login(alice.username, alice.password).expect(200)).body as AuthResponse;
    const res = await http().post("/api/tenants").set("Authorization", as(signedIn)).send({ name: "Quota Co" });
    expect(res.status).toBe(201);
    const owner = res.body as AuthResponse;
    const tenantId = owner.member!.tenantId;
    tenantIds.push(tenantId);
    const auth = as(owner);

    const quota = await http().get("/api/quota").set("Authorization", auth).expect(200);
    expect(quota.body).toMatchObject({
      plan: "free",
      limits: { counts: { apps: 1, members: 3 } },
      usage: { apps: 0, members: 1 },
    });

    const agentId = randomUUID();
    await app
      .get(DataSource)
      .query(`INSERT INTO agents ("id", "tenantId", "name") VALUES ($1, $2, 'Agent')`, [agentId, tenantId]);
    const createApp = (name: string) =>
      http().post("/api/apps").set("Authorization", auth).send({ name, appKey: "web", agentId });
    await createApp("One").expect(201);
    const refused = await createApp("Two").expect(403);
    expect(refused.body).toMatchObject({ code: "quota_exceeded", resource: "apps", limit: 1 });

    // The root and two pending invites fill the 3 seats; re-sending one replaces it.
    const invite = (email: string) =>
      http().post("/api/tenants/invites").set("Authorization", auth).send({ email, role: "user" });
    await invite(`seat1-${run}@example.com`).expect(204);
    await invite(`seat2-${run}@example.com`).expect(204);
    await invite(`seat3-${run}@example.com`).expect(403);
    await invite(`seat2-${run}@example.com`).expect(204);

    await app.get(DataSource).query(`UPDATE tenants SET plan = 'pro' WHERE id = $1`, [tenantId]);
    await createApp("Two").expect(201);
    await invite(`seat3-${run}@example.com`).expect(204);
  });
});
