import type { AppTokenPayload, Role } from "@snipet/shared";
import type { Request } from "express";
import type { ApiKeyEntity } from "#src/modules/api-key/api-key.entity.js";
import type { AppContext } from "#src/common/context/app-context.js";

/** Metadata key holding a route's strategies, set by @Private/@Public. */
export const AUTH = "auth";

/**
 * One way a route accepts being called. A user must be signed in to a tenant
 * with at least `minRole` there (none = any role), unless `anyTenant`: then a
 * session outside any tenant, as before onboarding, is accepted too.
 */
export type AuthStrategy =
  { type: "user"; minRole?: Role; anyTenant?: boolean } | { type: "apiKey" } | { type: "appToken" };

/** Who made the request, set by AuthGuard from the access token. */
export interface AuthUser {
  id: string;
  /** The tenant the session is in; null before the user joins one. */
  tenantId: string | null;
  /** The role in that tenant; null without one. */
  role: Role | null;
  name: string | null;
}

/**
 * How the request authenticated, set by AuthGuard on @Private routes.
 * `endUserId` is our id (EndUserEntity) of the end user it acts for.
 */
export type RequestAuth =
  | { type: "user"; user: AuthUser }
  /** `externalUserId`: the app's end user the key's backend acts for, from X-External-User-Id. */
  | { type: "apiKey"; apiKey: ApiKeyEntity; externalUserId: string | null; endUserId: string | null }
  | { type: "appToken"; token: AppTokenPayload; endUserId: string }
  /** A chat platform app's end user and the chat they wrote in, from a message the app's channel driver verified; never set by a guard. */
  | {
      type: "channel";
      app: { id: string; tenantId: string };
      externalUserId: string;
      endUserId: string;
      chatId: string;
      name: string | null;
    };

/** The route's config for one strategy type, e.g. the minimum role of `UserAuth(...)`. */
export type StrategyOptions<T extends AuthStrategy["type"]> = Extract<AuthStrategy, { type: T }>;

/**
 * Checks one kind of credential. Returns null when the request doesn't carry
 * it (or carries one meant for another strategy), so the guard tries the next;
 * throws when it's this strategy's credential but not acceptable.
 */
export interface AuthStrategyHandler<T extends AuthStrategy["type"]> {
  authenticate(ctx: AppContext, request: Request, options: StrategyOptions<T>): Promise<RequestAuth | null>;
}

/** The token of `Authorization: Bearer <token>`, if any. */
export function bearerToken(request: Request): string | undefined {
  const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
  return scheme === "Bearer" && token ? token : undefined;
}
