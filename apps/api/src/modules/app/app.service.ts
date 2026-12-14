import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { ConnectionService } from "#src/common/connection-sync/connection.service.js";
import { AppDriverRegistry, AppManifestRegistry } from "#src/core/app/app.registry.js";
import { env } from "#src/env.js";
import { LayeredCache } from "#src/infra/cache/layered-cache.service.js";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHmac, randomUUID } from "node:crypto";
import { DeepPartial, EntityManager, QueryDeepPartialEntity } from "typeorm";

import { AgentEntity } from "../agent/agent.entity.js";

import { AppEntity } from "./app.entity.js";

import type { AnonymousTokenResponse, AppTokenPayload, AppTokenResponse, issueAppTokenSchema } from "@snipet/shared";
import type { AppDrivers, ClientDriver } from "#src/core/app/driver.js";
import type { AppManifest } from "@snipet/shared/core";
import type { z } from "zod";
export const APP_TOKEN_AUDIENCE = "app";

/** Audience of anonymous refresh tokens: never accepted where an app token is. */
export const ANONYMOUS_REFRESH_AUDIENCE = "app-anonymous-refresh";

/**
 * Own key, derived from JWT_SECRET: the global AuthGuard verifies with
 * JWT_SECRET, so an app token can never pass as a dashboard access token.
 */
export const APP_TOKEN_SECRET = createHmac("sha256", env.JWT_SECRET).update("app-token").digest("hex");

const ANONYMOUS_TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
const ANONYMOUS_REFRESH_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days, renewed on every refresh

/** Cache key of an app's client options, cleared whenever the app changes. */
const clientKey = (id: string) => `app:${id}:client`;

/** An app's client driver with its options; null when the app has no client capability. */
type AppClient = { driver: ClientDriver; options: unknown } | null;

/** What the cache keeps of an app's client: the driver by key, the cache may be Redis and only holds JSON. */
type CachedClient = { driverKey: string; options: unknown } | null;

/** What an anonymous refresh token carries. */
type AnonymousRefreshPayload = { sub: string; app: { id: string } };

@Injectable()
export class AppService extends ConnectionService<AppEntity, AppManifest, AppDrivers> {
  protected readonly keyField = "appKey";

  constructor(
    manager: EntityManager,
    appManifestRegistry: AppManifestRegistry,
    appDriverRegistry: AppDriverRegistry,
    private readonly jwt: JwtService,
    private readonly cache: LayeredCache,
    private readonly quotaService: QuotaService,
  ) {
    super(manager, AppEntity, appManifestRegistry, appDriverRegistry);
  }

  override async create(ctx: AppContext, dto: DeepPartial<AppEntity>): Promise<AppEntity> {
    await this.quotaService.check(ctx, "apps");
    await this.checkAgent(ctx, dto.agentId!);
    return super.create(ctx, dto);
  }

  /**
   * Whether an app token of the app may be used from `origin`, asked of the
   * app's client driver on every request with one. An app without a client
   * capability takes no app tokens at all.
   */
  async allowsOrigin(ctx: AppContext, id: string, origin: string | undefined): Promise<boolean> {
    const client = await this.findClient(ctx, id);
    return !!client?.driver.allowsOrigin(origin, client.options);
  }

  override async deleteById(ctx: AppContext, id: string): Promise<void> {
    await super.deleteById(ctx, id);
    await this.cache.del(clientKey(id));
  }

  override async updateById(ctx: AppContext, id: string, dto: QueryDeepPartialEntity<AppEntity>): Promise<void> {
    if (dto.agentId !== undefined) await this.checkAgent(ctx, dto.agentId as string);
    await super.updateById(ctx, id, dto);
    await this.cache.del(clientKey(id));
  }

  /** Signs a token for one of the API key's app's end users. */
  async issueToken(
    ctx: AppContext,
    appId: string,
    dto: z.output<typeof issueAppTokenSchema>,
  ): Promise<AppTokenResponse> {
    if (dto.appId && dto.appId !== appId) throw new ForbiddenException("API key does not belong to this app");
    const app = await this.findById(ctx, appId);
    if (!this.clientOf(ctx, app)) throw new BadRequestException("this app's end users don't use app tokens");
    return this.signAppToken(
      { sub: dto.externalUserId, user: { name: dto.name, email: dto.email, metadata: dto.metadata }, app },
      dto.expiresInSeconds,
    );
  }

  /**
   * An app whose client lets end users in anonymously, called from an origin
   * it allows. Any other app is a 404, so private apps can't be probed.
   */
  async findPublic(ctx: AppContext, id: string, origin: string | undefined): Promise<AppEntity> {
    // Unscoped: a public request has no tenant; the app is what tells it.
    const app = await this.repository(ctx.unscoped()).findOneBy({ id });
    const client = app && this.clientOf(ctx, app);
    if (!app || !client?.driver.allowsAnonymous(client.options)) throw new NotFoundException("App not found");
    if (!origin || !client.driver.allowsOrigin(origin, client.options)) {
      throw new ForbiddenException("origin not allowed");
    }
    return app;
  }

  /**
   * Tokens for an anonymous end user: a new one, or the refresh token's (which
   * is rotated). The sub is always server-made, so a client can't pick whose
   * sessions it reads.
   */
  async issueAnonymousToken(
    ctx: AppContext,
    id: string,
    origin: string | undefined,
    refreshToken?: string,
  ): Promise<AnonymousTokenResponse> {
    const app = await this.findPublic(ctx, id, origin);
    let sub = `anon:${randomUUID()}`;
    if (refreshToken) {
      const payload = await this.jwt
        .verifyAsync<AnonymousRefreshPayload>(refreshToken, {
          secret: APP_TOKEN_SECRET,
          audience: ANONYMOUS_REFRESH_AUDIENCE,
        })
        .catch(() => null);
      if (payload?.app.id !== app.id) throw new UnauthorizedException("invalid or expired refresh token");
      sub = payload.sub;
    }

    const refresh: AnonymousRefreshPayload = { sub, app: { id: app.id } };
    const [access, nextRefreshToken] = await Promise.all([
      this.signAppToken({ sub, user: {}, app }, ANONYMOUS_TOKEN_TTL_SECONDS),
      this.jwt.signAsync(refresh, {
        secret: APP_TOKEN_SECRET,
        audience: ANONYMOUS_REFRESH_AUDIENCE,
        expiresIn: ANONYMOUS_REFRESH_TTL_SECONDS,
      }),
    ]);
    return { ...access, refreshToken: nextRefreshToken };
  }

  /** The app's client, cached: asked on every request with an app token. Unscoped by the caller when it has no tenant yet. */
  private async findClient(ctx: AppContext, id: string): Promise<AppClient> {
    const cached = await this.cache.run(clientKey(id), async (): Promise<CachedClient> => {
      const client = this.clientOf(ctx, await this.findById(ctx, id));
      return client && { driverKey: client.driver.key, options: client.options };
    });
    return cached && { driver: this.drivers.get("client", cached.driverKey), options: cached.options };
  }

  private clientOf(_ctx: AppContext, app: AppEntity): AppClient {
    const resolved = this.drivers.resolve(this.manifests.get(app.appKey), "client", app.config);
    return resolved ? { driver: resolved.driver, options: resolved.options } : null;
  }

  /** The app's agent must be one of the tenant's. */
  private async checkAgent(ctx: AppContext, agentId: string): Promise<void> {
    if (!(await this.repositoryOf(ctx, AgentEntity).existsBy({ id: agentId }))) {
      throw new NotFoundException("Agent not found");
    }
  }

  private async signAppToken(
    { sub, user, app }: { sub: string; user: AppTokenPayload["user"]; app: AppEntity },
    expiresInSeconds: number,
  ): Promise<AppTokenResponse> {
    const payload: AppTokenPayload = { sub, user, app: { id: app.id, name: app.name }, tid: app.tenantId };
    const token = await this.jwt.signAsync(payload, {
      secret: APP_TOKEN_SECRET,
      audience: APP_TOKEN_AUDIENCE,
      expiresIn: expiresInSeconds,
    });
    return { token, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) };
  }
}
