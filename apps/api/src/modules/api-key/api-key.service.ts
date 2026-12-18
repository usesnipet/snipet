import { AppManifestRegistry } from "#src/core/app/app.registry.js";
import { AppEntity } from "#src/modules/app/app.entity.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { CrudService } from "@snipet/server-common";
import { createHash, randomBytes } from "node:crypto";
import { DeepPartial, EntityManager } from "typeorm";

import { ApiKeyEntity } from "./api-key.entity.js";

import type { AppContext } from "#src/common/context/app-context.js";

import type { ApiKeyWithSecret } from "@snipet/shared";

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** "sn_" + 32 random bytes. The key has full entropy, so a fast hash is enough. */
function generateKey() {
  const key = `sn_${randomBytes(32).toString("base64url")}`;
  return { key, keyId: key.slice(0, 10), hash: hashKey(key) };
}

@Injectable()
export class ApiKeyService extends CrudService<ApiKeyEntity, AppContext> {
  constructor(
    manager: EntityManager,
    private readonly quotaService: QuotaService,
    private readonly appManifestRegistry: AppManifestRegistry,
  ) {
    super(manager, ApiKeyEntity);
  }

  /** Returns the plain key once; the hash stays out of the response, like every other query. */
  override async create(ctx: AppContext, dto: DeepPartial<ApiKeyEntity>): Promise<ApiKeyEntity & ApiKeyWithSecret> {
    await this.quotaService.check(ctx, "apiKeys");
    await this.checkAppIssuesKeys(ctx, dto.appId!);
    const { key, ...generated } = generateKey();
    const { hash, ...apiKey } = await super.create(ctx, { ...dto, ...generated });
    return { ...apiKey, key };
  }

  /** Swaps in a new key; the previous one stops working immediately. */
  async roll(ctx: AppContext, id: string): Promise<ApiKeyWithSecret> {
    const { key, ...generated } = generateKey();
    await super.updateById(ctx, id, generated);
    return { ...(await this.findById(ctx, id)), key };
  }

  /** The active, unexpired key matching `key`; throws 401/403 otherwise. */
  async verify(ctx: AppContext, key: string): Promise<ApiKeyEntity> {
    const apiKey = await this.repository(ctx).findOneBy({ hash: hashKey(key) });
    if (!apiKey) throw new UnauthorizedException("invalid api key");
    if (!apiKey.active) throw new ForbiddenException("api key is disabled");
    if (apiKey.expiresAt && apiKey.expiresAt < new Date()) throw new ForbiddenException("api key is expired");
    return apiKey;
  }

  /** Refuses an app whose kind has no API keys (a chat platform's). An app that isn't the tenant's is left to the save. */
  private async checkAppIssuesKeys(ctx: AppContext, appId: string): Promise<void> {
    const app = await this.repositoryOf(ctx, AppEntity).findOneBy({ id: appId });
    if (app && !this.appManifestRegistry.find(app.appKey)?.issuesApiKeys) {
      throw new BadRequestException("this app doesn't use API keys");
    }
  }
}
