import { ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

import { DEFAULT_TENANT_ID } from "#src/common/tenant/tenant-owned-entity.js";
import { APP_TOKEN_AUDIENCE, APP_TOKEN_SECRET, AppService } from "#src/modules/app/app.service.js";
import { EndUserService } from "#src/modules/end-user/end-user.service.js";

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
  private readonly logger = new Logger(AppTokenStrategy.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly appService: AppService,
    private readonly endUserService: EndUserService,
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
    const isAllowed = await this.appService
      .allowsOrigin(ctx.unscoped(), payload.app.id, request.headers.origin)
      .catch((error: unknown) => {
        // Only a deleted app is expected; anything else (DB down) reaches the client as one too.
        if (!(error instanceof NotFoundException)) {
          this.logger.error(
            `app ${payload.app.id}: looking it up for an app token failed: ${String(error)}`,
            error instanceof Error ? error.stack : undefined,
          );
        }
        return null;
      });
    if (isAllowed === null) throw new UnauthorizedException("app no longer exists");
    if (!isAllowed) throw new ForbiddenException("origin not allowed");
    // Tokens from before tenants carry none: see AppContext.credentialTenantId.
    const endUserId = await this.endUserService.ensure(ctx.withTenant(payload.tid ?? DEFAULT_TENANT_ID), {
      appId: payload.app.id,
      externalId: payload.sub,
      name: payload.user.name,
    });
    return { type: "appToken", token: payload, endUserId };
  }
}
