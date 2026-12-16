import { APP_TOKEN_AUDIENCE, APP_TOKEN_SECRET } from "#src/modules/app/app.service.js";
import { BadRequestException, ExecutionContext, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { Role } from "@snipet/shared";

import { AppContext } from "../context/app-context.js";
import { AccountAuth, ApiKeyAuth, AppTokenAuth, Private, Public, UserAuth } from "../decorators/auth.decorator.js";

import { AuthGuard } from "./auth.guard.js";
import { ApiKeyStrategy } from "./strategies/api-key.strategy.js";
import { AppTokenStrategy } from "./strategies/app-token.strategy.js";
import { UserStrategy } from "./strategies/user.strategy.js";

import type { ApiKeyService } from "#src/modules/api-key/api-key.service.js";
import type { AppService } from "#src/modules/app/app.service.js";
import type { EndUserService } from "#src/modules/end-user/end-user.service.js";

const jwt = new JwtService({ secret: "test" });
const apiKeys = {
  verify: (_ctx: unknown, key: string) => Promise.resolve({ id: key, appId: "app-1" }),
} as unknown as ApiKeyService;
/** An app whose client allows https://shop.com and servers (no Origin). */
const apps = {
  allowsOrigin: (_ctx: unknown, _id: string, origin?: string) =>
    Promise.resolve(!origin || origin === "https://shop.com"),
} as unknown as AppService;
const endUsers = {
  ensure: (_ctx: unknown, { appId, externalId }: { appId: string; externalId: string }) =>
    Promise.resolve(`${appId}/${externalId}`),
} as unknown as EndUserService;
const guard = new AuthGuard(
  new Reflector(),
  new UserStrategy(jwt),
  new ApiKeyStrategy(apiKeys, endUsers),
  new AppTokenStrategy(jwt, apps, endUsers),
);

// Builds a route from class/method decorators and runs the guard with headers.
function run(
  decorators: { cls?: ClassDecorator & MethodDecorator; method?: ClassDecorator & MethodDecorator },
  headers: Record<string, string> = {},
) {
  class Controller {
    handler() {}
  }
  decorators.cls?.(Controller);
  if (decorators.method) {
    const descriptor = Object.getOwnPropertyDescriptor(Controller.prototype, "handler")!;
    decorators.method(Controller.prototype, "handler", descriptor);
  }
  const request = { headers, ctx: AppContext.create("test") };
  const ctx = {
    getHandler: () => Object.getOwnPropertyDescriptor(Controller.prototype, "handler")!.value as () => void,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return guard.canActivate(ctx).then(() => request.ctx.auth);
}

const bearer = (role: Role) => ({ authorization: `Bearer ${jwt.sign({ sub: "u-1", tid: "t-1", role })}` });
/** A session outside any tenant, as before onboarding. */
const tenantless = { authorization: `Bearer ${jwt.sign({ sub: "u-1" })}` };
const appToken = {
  authorization: `Bearer ${jwt.sign(
    { sub: "end-user", user: {}, app: { id: "app-1", name: "Shop" } },
    { secret: APP_TOKEN_SECRET, audience: APP_TOKEN_AUDIENCE },
  )}`,
};

describe("AuthGuard", () => {
  it("denies routes without @Public or @Private", async () => {
    await expect(run({})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lets @Public routes through without credentials", async () => {
    await expect(run({ cls: Public() })).resolves.toBeUndefined();
  });

  it("accepts a user with an allowed role", async () => {
    await expect(run({ cls: Private(UserAuth(Role.Admin)) }, bearer(Role.Admin))).resolves.toEqual({
      type: "user",
      user: { id: "u-1", tenantId: "t-1", role: Role.Admin, name: null },
    });
  });

  it("rejects a session outside any tenant on tenant routes", async () => {
    await expect(run({ cls: Private(UserAuth()) }, tenantless)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("accepts a session outside any tenant on account routes", async () => {
    await expect(run({ cls: Private(AccountAuth()) }, tenantless)).resolves.toEqual({
      type: "user",
      user: { id: "u-1", tenantId: null, role: null, name: null },
    });
  });

  it("accepts roles above the minimum and rejects those below", async () => {
    const route = { cls: Private(UserAuth(Role.Maintainer)) };
    for (const role of [Role.Maintainer, Role.Admin, Role.Root]) {
      await expect(run(route, bearer(role))).resolves.toMatchObject({ user: { role } });
    }
    await expect(run(route, bearer(Role.User))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("accepts an API key when the route allows it", async () => {
    await expect(run({ cls: Private(UserAuth(), ApiKeyAuth()) }, { "x-api-key": "k" })).resolves.toMatchObject({
      type: "apiKey",
      externalUserId: null,
      endUserId: null,
    });
  });

  it("takes the API key's end user from X-External-User-Id", async () => {
    const route = { cls: Private(ApiKeyAuth()) };
    await expect(run(route, { "x-api-key": "k", "x-external-user-id": "eu-1" })).resolves.toMatchObject({
      externalUserId: "eu-1",
      endUserId: "app-1/eu-1",
    });
    await expect(run(route, { "x-api-key": "k", "x-external-user-id": "" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("method decorators override the class's", async () => {
    const route = { cls: Private(UserAuth(), ApiKeyAuth()), method: Private(ApiKeyAuth()) };
    await expect(run(route, bearer(Role.Admin))).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(run({ cls: Private(UserAuth()), method: Public() })).resolves.toBeUndefined();
  });

  it("rejects an invalid token", async () => {
    await expect(run({ cls: Private(UserAuth()) }, { authorization: "Bearer nope" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("accepts an app token after a user strategy rejects it", async () => {
    await expect(run({ cls: Private(UserAuth(Role.Admin), AppTokenAuth()) }, appToken)).resolves.toMatchObject({
      type: "appToken",
      token: { sub: "end-user", app: { id: "app-1" } },
      endUserId: "app-1/end-user",
    });
  });

  it("app tokens and user tokens don't pass for each other", async () => {
    await expect(run({ cls: Private(UserAuth()) }, appToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(run({ cls: Private(AppTokenAuth()) }, bearer(Role.Admin))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("lets the app's client driver check a browser's Origin", async () => {
    const route = { cls: Private(AppTokenAuth()) };
    await expect(run(route, { ...appToken, origin: "https://shop.com" })).resolves.toMatchObject({ type: "appToken" });
    await expect(run(route, { ...appToken, origin: "https://evil.com" })).rejects.toBeInstanceOf(ForbiddenException);
    // Servers send no Origin.
    await expect(run(route, appToken)).resolves.toMatchObject({ type: "appToken" });
  });
});
