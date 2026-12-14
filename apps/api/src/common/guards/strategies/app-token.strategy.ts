import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

import { APP_TOKEN_AUDIENCE, APP_TOKEN_SECRET, AppService } from "#src/modules/app/app.service.js";

import { bearerToken } from "./auth-strategy.js";

import type { AppTokenPayload } from "@snipet/shared";
import type { AppContext } from "#src/common/context/app-context.js";
import type { Request } from "express";
import type { AuthStrategyHandler, RequestAuth } from "./auth-strategy.js";

/**
 * An app's end users, e.g. the widget: a Bearer app token. The app's client
 * driver decides where the token may be used from (the browser driver checks
 * Origin, so a leaked token can't be used from another site); an app without
 * a client capability takes none.
 */
@Injectable()
export class AppTokenStrategy implements AuthStrategyHandler<"appToken"> {
  constructor(
    private readonly jwt: JwtService,
    private readonly apps: AppService,
  ) {}

  async authenticate(ctx: AppContext, request: Request): Promise<RequestAuth | null> {
    const token = bearerToken(request);
    if (!token) return null;
    const payload = await this.jwt
      .verifyAsync<AppTokenPayload>(token, { secret: APP_TOKEN_SECRET, audience: APP_TOKEN_AUDIENCE })
      .catch(() => null);
    if (!payload) return null;

    // Caught outside the cache, so a failed lookup (deleted app, DB down) is never cached.
    // Unscoped: the request has no tenant until this strategy accepts the token.
    const isAllowed = await this.apps
      .allowsOrigin(ctx.unscoped(), payload.app.id, request.headers.origin)
      .catch(() => null);
    if (isAllowed === null) throw new UnauthorizedException("app no longer exists");
    if (!isAllowed) throw new ForbiddenException("origin not allowed");
    return { type: "appToken", token: payload };
  }
}
