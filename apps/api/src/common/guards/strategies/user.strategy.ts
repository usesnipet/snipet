import { ForbiddenException, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { hasRole } from "@snipet/shared";

import { bearerToken } from "./auth-strategy.js";

import type { Role } from "@snipet/shared";
import type { AppContext } from "#src/common/context/app-context.js";
import type { Request } from "express";
import type { AuthStrategyHandler, RequestAuth, StrategyOptions } from "./auth-strategy.js";

/** What a dashboard access token carries. */
export interface AccessTokenPayload {
  sub: string;
  /** The tenant. Absent before the user joins one. */
  tid?: string;
  /** The role in that tenant. */
  role?: Role;
  /** Absent on tokens issued before it was added. */
  name?: string;
}

/** Dashboard users: a Bearer access token signed with JWT_SECRET. */
@Injectable()
export class UserStrategy implements AuthStrategyHandler<"user"> {
  constructor(private readonly jwt: JwtService) {}

  async authenticate(
    _ctx: AppContext,
    request: Request,
    { minRole, anyTenant }: StrategyOptions<"user">,
  ): Promise<RequestAuth | null> {
    const token = bearerToken(request);
    if (!token) return null;
    const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token).catch(() => null);
    if (!payload) return null;
    if (!anyTenant) {
      if (!payload.tid) throw new ForbiddenException("not signed in to a tenant");
      if (!hasRole(payload.role, minRole)) throw new ForbiddenException("insufficient role");
    }
    return {
      type: "user",
      user: {
        id: payload.sub,
        tenantId: payload.tid ?? null,
        role: payload.role ?? null,
        name: payload.name ?? null,
      },
    };
  }
}
