import { AppDriverRegistry, AppManifestRegistry } from "#src/core/app/app.registry.js";
import { BrowserClientDriver } from "#src/drivers/app/providers/browser/browser.client.js";
import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { LayeredCache, InMemoryCacheStore } from "#src/infra/cache/index.js";
import { JwtService } from "@nestjs/jwt";
import { Logger } from "@nestjs/common";
import { issueAppTokenSchema } from "@snipet/shared";
import { appManifestSchema } from "@snipet/shared/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { ANONYMOUS_REFRESH_AUDIENCE, APP_TOKEN_AUDIENCE, APP_TOKEN_SECRET, AppService } from "./app.service.js";

import type { AppTokenPayload } from "@snipet/shared";
import type { EntityManager } from "typeorm";
import type { ChannelDriver } from "#src/core/app/driver.js";
import type { AppEntity } from "./app.entity.js";
/** A real in-memory cache, fresh per service so tests don't share entries. */
const memoryCache = () => new LayeredCache([new InMemoryCacheStore({ sweepMs: 0 })]);

const ctx = AppContext.create("test");

/** A manager whose every repository is `repo`. */
const managerOf = (repo: object) => ({ getRepository: () => repo }) as unknown as EntityManager;

/** One of the app manifests Snipet ships. */
const shippedManifest = (key: string): unknown =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, `../../drivers/app/manifests/${key}.json`), "utf8"));

/** The real web and backend manifests on the real browser driver, and "chat": a chat platform app on a stand-in driver. */
async function appRegistries() {
  const chat = { key: "chat", name: "Chat", capabilities: { channel: { driver: "fake" } } };
  const fakeDriver = { key: "fake", validateOptions: (options: unknown) => options } as ChannelDriver;
  const driverRegistry = new AppDriverRegistry({ channel: [fakeDriver], client: [new BrowserClientDriver()] });
  const manifestRegistry = new AppManifestRegistry(
    "app",
    () => [
      { source: "web", raw: shippedManifest("web") },
      { source: "backend", raw: shippedManifest("backend") },
      { source: "chat", raw: chat },
    ],
    appManifestSchema,
    driverRegistry,
    new Logger("test"),
  );
  await manifestRegistry.init();
  return { manifestRegistry, driverRegistry };
}

/** An AppService on `repo`, with real token signing, cache and registries. */
async function serviceOf(repo: object, jwt: JwtService) {
  const { manifestRegistry, driverRegistry } = await appRegistries();
  return new AppService(
    managerOf(repo),
    manifestRegistry,
    driverRegistry,
    jwt,
    memoryCache(),
    new QuotaService({} as never, new QuotaPolicy()),
  );
}

const agentId = "00000000-0000-4000-8000-000000000001";

/** A stored web app allowing `origins`, open to anonymous users when `isPublic`. */
const webApp = ({
  origins = [] as string[],
  isPublic = false,
  ...fields
}: Partial<AppEntity> & { origins?: string[]; isPublic?: boolean } = {}) =>
  ({
    name: "Shop",
    appKey: "web",
    agentId,
    config: { allowedOrigins: origins, public: isPublic },
    ...fields,
  }) as AppEntity;

/** A stored chat platform app: no client, so no app tokens. */
const chatApp = (id: string) => ({ id, name: "Bot", appKey: "chat", agentId, config: {} }) as AppEntity;

async function setup(agentExists = true) {
  // Same registration as AuthModule, so the access-token secret is the default.
  const jwt = new JwtService({ secret: env.JWT_SECRET });
  // Stand-in for the repository writes and the agent lookup, reached only when the checks before them pass.
  const repo = { update: () => Promise.resolve({ affected: 1 }), existsBy: () => Promise.resolve(agentExists) };
  const service = await serviceOf(repo, jwt);
  service.findById = (_ctx: AppContext, id: string) => Promise.resolve(webApp({ id }));
  return { jwt, service };
}

const appId = "app-1";

describe("AppService.issueToken", () => {
  it("signs the end user and the API key's app into the token", async () => {
    const { jwt, service } = await setup();
    const dto = issueAppTokenSchema.parse({ externalUserId: "u-42", name: "Ana", email: "ana@shop.com" });

    const { token, expiresAt } = await service.issueToken(ctx, appId, dto);
    const payload = await jwt.verifyAsync<AppTokenPayload & { aud: string; exp: number }>(token, {
      secret: APP_TOKEN_SECRET,
      audience: APP_TOKEN_AUDIENCE,
    });

    expect(payload.sub).toBe("u-42");
    expect(payload.user).toEqual({ name: "Ana", email: "ana@shop.com" });
    expect(payload.app).toEqual({ id: "app-1", name: "Shop" });
    expect(Math.abs(payload.exp * 1000 - expiresAt.getTime())).toBeLessThan(2000);
  });

  it("drops empty name and email", async () => {
    const { jwt, service } = await setup();
    const dto = issueAppTokenSchema.parse({ externalUserId: "u-42", name: "", email: "" });

    const { token } = await service.issueToken(ctx, appId, dto);
    const payload = await jwt.verifyAsync<AppTokenPayload>(token, {
      secret: APP_TOKEN_SECRET,
      audience: APP_TOKEN_AUDIENCE,
    });

    expect(payload.user).toEqual({});
  });

  it("rejects an API key from another app", async () => {
    const { service } = await setup();
    const dto = issueAppTokenSchema.parse({ externalUserId: "u-42", appId: "00000000-0000-4000-8000-000000000000" });

    await expect(service.issueToken(ctx, appId, dto)).rejects.toThrow("API key does not belong to this app");
  });

  it.each(["chat", "backend"])("refuses a %s app, whose end users don't use app tokens", async (appKey) => {
    const { service } = await setup();
    service.findById = (_ctx: AppContext, id: string) => Promise.resolve({ ...chatApp(id), appKey });

    await expect(service.issueToken(ctx, appId, issueAppTokenSchema.parse({ externalUserId: "u-42" }))).rejects.toThrow(
      "don't use app tokens",
    );
  });

  // The global AuthGuard verifies with JWT_SECRET; an app token must never pass it.
  it("can't be verified as a dashboard access token", async () => {
    const { jwt, service } = await setup();
    const { token } = await service.issueToken(ctx, appId, issueAppTokenSchema.parse({ externalUserId: "u-42" }));

    await expect(jwt.verifyAsync(token)).rejects.toThrow();
  });
});

describe("AppService.issueAnonymousToken", () => {
  const origin = "https://shop.com";

  async function setupPublic(app: Partial<AppEntity> = {}) {
    const jwt = new JwtService({ secret: env.JWT_SECRET });
    const stored = { ...webApp({ id: appId, isPublic: true, origins: [origin] }), ...app };
    const repo = { findOneBy: ({ id }: Partial<AppEntity>) => Promise.resolve(id === stored.id ? stored : null) };
    return { jwt, service: await serviceOf(repo, jwt) };
  }

  const verifyAccess = (jwt: JwtService, token: string) =>
    jwt.verifyAsync<AppTokenPayload>(token, { secret: APP_TOKEN_SECRET, audience: APP_TOKEN_AUDIENCE });

  it("creates a new anonymous end user, then keeps it across refreshes", async () => {
    const { jwt, service } = await setupPublic();

    const first = await service.issueAnonymousToken(ctx, appId, origin);
    const firstSub = (await verifyAccess(jwt, first.token)).sub;
    expect(firstSub).toMatch(/^anon:/);

    const refreshed = await service.issueAnonymousToken(ctx, appId, origin, first.refreshToken);
    expect((await verifyAccess(jwt, refreshed.token)).sub).toBe(firstSub);

    const other = await service.issueAnonymousToken(ctx, appId, origin);
    expect((await verifyAccess(jwt, other.token)).sub).not.toBe(firstSub);
  });

  it("rejects an origin outside allowedOrigins, or none", async () => {
    const { service } = await setupPublic();

    await expect(service.issueAnonymousToken(ctx, appId, "https://evil.com")).rejects.toThrow("origin not allowed");
    await expect(service.issueAnonymousToken(ctx, appId, undefined)).rejects.toThrow("origin not allowed");
  });

  it("hides apps closed to anonymous users, and apps without a client", async () => {
    const closed = await setupPublic({ config: { allowedOrigins: [origin], public: false } });
    await expect(closed.service.issueAnonymousToken(ctx, appId, origin)).rejects.toThrow("App not found");

    const chat = await setupPublic(chatApp(appId));
    await expect(chat.service.issueAnonymousToken(ctx, appId, origin)).rejects.toThrow("App not found");
  });

  it("rejects a refresh token from another app, or an access token as refresh", async () => {
    const { jwt, service } = await setupPublic();
    const foreign = await jwt.signAsync(
      { sub: "anon:x", app: { id: "app-2" } },
      { secret: APP_TOKEN_SECRET, audience: ANONYMOUS_REFRESH_AUDIENCE },
    );
    const { token } = await service.issueAnonymousToken(ctx, appId, origin);

    await expect(service.issueAnonymousToken(ctx, appId, origin, foreign)).rejects.toThrow(
      "invalid or expired refresh token",
    );
    await expect(service.issueAnonymousToken(ctx, appId, origin, token)).rejects.toThrow(
      "invalid or expired refresh token",
    );
  });

  // The refresh token is long-lived: it must never work as an app token.
  it("refresh token can't be verified as an app token", async () => {
    const { jwt, service } = await setupPublic();
    const { refreshToken } = await service.issueAnonymousToken(ctx, appId, origin);

    await expect(verifyAccess(jwt, refreshToken)).rejects.toThrow();
  });
});

describe("AppService config", () => {
  const origin = "https://shop.com";

  it("needs origins to let anonymous users in", async () => {
    const { service } = await setup();

    await expect(service.updateById(ctx, appId, { config: { public: true } })).rejects.toThrow(
      "invalid driver options",
    );
    await expect(
      service.updateById(ctx, appId, { config: { public: true, allowedOrigins: [origin] } }),
    ).resolves.toBeUndefined();
  });

  it("refuses an origin with a path", async () => {
    const { service } = await setup();

    await expect(service.updateById(ctx, appId, { config: { allowedOrigins: ["https://shop.com/"] } })).rejects.toThrow(
      "invalid driver options",
    );
  });

  it("rejects an agent the tenant doesn't have", async () => {
    const { service } = await setup(false);

    await expect(service.updateById(ctx, appId, { agentId })).rejects.toThrow("Agent not found");
  });
});

describe("AppService.allowsOrigin", () => {
  it("asks the app's client driver, caching it until the app is updated", async () => {
    const { service } = await setup();
    let origins = ["https://shop.com"];
    let reads = 0;
    service.findById = (_ctx: AppContext, id: string) => {
      reads++;
      return Promise.resolve(webApp({ id, origins }));
    };

    expect(await service.allowsOrigin(ctx, appId, "https://shop.com")).toBe(true);
    expect(await service.allowsOrigin(ctx, appId, "https://evil.com")).toBe(false);
    // Servers send no Origin.
    expect(await service.allowsOrigin(ctx, appId, undefined)).toBe(true);
    expect(reads).toBe(1);

    origins = ["https://new.shop.com"];
    await service.updateById(ctx, appId, { config: { allowedOrigins: origins } });
    expect(await service.allowsOrigin(ctx, appId, "https://new.shop.com")).toBe(true);
  });

  it("allows nothing on an app without a client", async () => {
    const { service } = await setup();
    service.findById = (_ctx: AppContext, id: string) => Promise.resolve(chatApp(id));

    expect(await service.allowsOrigin(ctx, appId, undefined)).toBe(false);
  });

  it("doesn't cache a failed lookup", async () => {
    const { service } = await setup();
    let fail = true;
    service.findById = (_ctx: AppContext, id: string) =>
      fail ? Promise.reject(new Error("db down")) : Promise.resolve(webApp({ id, origins: ["https://shop.com"] }));

    await expect(service.allowsOrigin(ctx, appId, "https://shop.com")).rejects.toThrow("db down");
    fail = false;
    expect(await service.allowsOrigin(ctx, appId, "https://shop.com")).toBe(true);
  });
});
