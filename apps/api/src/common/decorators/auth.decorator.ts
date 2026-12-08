import { SetMetadata } from "@nestjs/common";

import { AUTH } from "../guards/strategies/auth-strategy.js";

import type { Role } from "@snipet/shared";
import type { AuthStrategy } from "../guards/strategies/auth-strategy.js";

/** `Authorization: Bearer <access token>`, optionally with at least `minRole`: higher roles pass too. */
export const UserAuth = (minRole?: Role): AuthStrategy => ({ type: "user", minRole });

/** A signed-in user, in a tenant or not yet: for onboarding routes (create or join a tenant, pick one). */
export const AccountAuth = (): AuthStrategy => ({ type: "user", anyTenant: true });

/** `X-API-Key: <key>`. */
export const ApiKeyAuth = (): AuthStrategy => ({ type: "apiKey" });

/** `Authorization: Bearer <app token>`: an app's end user, e.g. from the widget. */
export const AppTokenAuth = (): AuthStrategy => ({ type: "appToken" });

/** On a class or method; the method's wins. Routes with neither are denied. */
export const Private = (...strategies: AuthStrategy[]) => SetMetadata(AUTH, strategies);
export const Public = () => SetMetadata(AUTH, []);
