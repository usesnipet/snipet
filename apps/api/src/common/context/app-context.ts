import { InternalServerErrorException } from "@nestjs/common";
import { BaseContext } from "@snipet/server-common";

import { DEFAULT_TENANT_ID, isTenantOwned } from "../tenant/tenant-owned-entity.js";
import { TenantRepository } from "../tenant/tenant-repository.js";

import type { AppTokenPayload } from "@snipet/shared";
import type { ObjectLiteral, Repository, WhereExpressionBuilder } from "typeorm";
import type { ApiKeyEntity } from "#src/modules/api-key/api-key.entity.js";
import type { AuthUser, RequestAuth } from "../guards/strategies/auth-strategy.js";
import type { CoreContext, Owner } from "#src/core/context.js";

/**
 * The API's context. New fields go here, readonly, each with its own `withX`.
 *
 * The auth getters throw 500, not 401: AuthGuard already rejected callers
 * without the route's credential, so reaching one with the wrong (or no) auth
 * means the route's @Private doesn't match what its code reads.
 */
export class AppContext extends BaseContext implements CoreContext {
  /** How the request authenticated, set by AuthGuard on @Private routes. */
  readonly auth?: RequestAuth;

  /** Set where there is no credential to read it from (bootstrap, jobs); read it through `tenantId`. */
  readonly assignedTenantId?: string;

  /** Queries see every tenant's rows. Only for lookups that find the tenant (a key, a token, a public app) and for jobs. */
  readonly isUnscoped?: boolean;

  private constructor(readonly requestId: string) {
    super();
  }

  /** Not frozen in the constructor: subclass fields are set after super(). */
  static create(requestId: string): AppContext {
    const ctx = new AppContext(requestId);
    Object.freeze(ctx);
    return ctx;
  }

  withAuth(auth: RequestAuth): this {
    // `Partial<this>` can't be checked against a concrete object while `this` is generic.
    return this.with({ auth } as Partial<this>);
  }

  withTenant(tenantId: string): this {
    return this.with({ assignedTenantId: tenantId, isUnscoped: false } as Partial<this>);
  }

  /** A copy whose queries see every tenant: see `isUnscoped`. */
  unscoped(): this {
    return this.with({ isUnscoped: true } as Partial<this>);
  }

  /** Confines tenant-owned repositories to `tenantId`; throws without a tenant, unless unscoped. */
  override scopeRepository<E extends ObjectLiteral>(repository: Repository<E>): Repository<E> {
    if (this.isUnscoped || !isTenantOwned(repository.target)) return repository;
    return new TenantRepository(repository, this.tenantId);
  }

  /**
   * Adds the tenant to a query builder's conditions, which repositories can't
   * do for you. Call it after the builder's last `where()`, which would drop it.
   */
  scopeQuery<Q extends WhereExpressionBuilder>(queryBuilder: Q): Q {
    return this.isUnscoped ? queryBuilder : queryBuilder.andWhere({ tenantId: this.tenantId });
  }

  /**
   * The tenant the request acts in: the assigned one, else the credential's.
   * Throws when there is none, so a missing tenant fails closed instead of
   * reading every tenant's rows.
   */
  get tenantId(): string {
    const tenantId = this.assignedTenantId ?? this.credentialTenantId();
    if (!tenantId) throw new InternalServerErrorException("no tenant in context");
    return tenantId;
  }

  /** The logged-in user. */
  get user(): AuthUser {
    return this.authOf("user").user;
  }

  /** The key that authenticated the request. */
  get apiKey(): ApiKeyEntity {
    return this.authOf("apiKey").apiKey;
  }

  /** The app token's payload. */
  get appToken(): AppTokenPayload {
    return this.authOf("appToken").token;
  }

  /** Who the request acts for, whichever credential it used. */
  get owner(): Owner {
    const auth = this.authOf();
    switch (auth.type) {
      case "user":
        return { userId: auth.user.id, appId: null, externalUserId: null, name: auth.user.name };
      case "appToken":
        return {
          userId: null,
          appId: auth.token.app.id,
          externalUserId: auth.token.sub,
          name: auth.token.user.name ?? null,
        };
      case "channel":
        return { userId: null, appId: auth.app.id, externalUserId: auth.externalUserId, name: auth.name };
      case "apiKey":
        return { userId: null, appId: auth.apiKey.appId, externalUserId: auth.externalUserId, name: null };
    }
  }

  /** Our id of the end user the request acts for; null for a panel user or an app acting for itself. */
  get endUserId(): string | null {
    const auth = this.authOf();
    return auth.type === "user" ? null : auth.endUserId;
  }

  /** The chat platform's chat the request came from, which owns its session; null outside chat platforms. */
  get chatId(): string | null {
    const auth = this.authOf();
    return auth.type === "channel" ? auth.chatId : null;
  }

  /**
   * The tenant the credential was issued for. A user may be in none yet. App
   * tokens from before tenants carry none and can only come from a self-hosted
   * install, whose one tenant is the default.
   */
  private credentialTenantId(): string | undefined {
    switch (this.auth?.type) {
      case "user":
        return this.auth.user.tenantId ?? undefined;
      case "apiKey":
        return this.auth.apiKey.tenantId;
      case "appToken":
        return this.auth.token.tid ?? DEFAULT_TENANT_ID;
      case "channel":
        return this.auth.app.tenantId;
      default:
        return undefined;
    }
  }

  /** The request's auth, of `type` when given; throws when it's missing or another type. */
  private authOf<T extends RequestAuth["type"]>(type?: T): Extract<RequestAuth, { type: T }> {
    if (!this.auth) throw new InternalServerErrorException("route reads the caller but isn't @Private");
    if (type && this.auth.type !== type) {
      throw new InternalServerErrorException(`route reads a ${type} but authenticated with ${this.auth.type}`);
    }
    return this.auth as Extract<RequestAuth, { type: T }>;
  }
}
