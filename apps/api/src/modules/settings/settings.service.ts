import { Injectable } from "@nestjs/common";
import { EntityManager, Repository } from "typeorm";

import { AppContext } from "#src/common/context/app-context.js";

import { SettingEntity } from "./settings.entity.js";

import type { Settings, UpdateSettings } from "@snipet/shared";

const DEFAULTS: Settings = {};

const entries = (settings: UpdateSettings) => Object.entries(settings).map(([key, value]) => ({ key, value }));

@Injectable()
export class SettingsService {
  constructor(private readonly manager: EntityManager) {}

  /** The tenant's settings, joining the context's transaction when there is one. */
  private repository(ctx: AppContext): Repository<SettingEntity> {
    return ctx.scopeRepository((ctx.tx ?? this.manager).getRepository(SettingEntity));
  }

  /** Every setting, stored value or default; rows of settings no longer in DEFAULTS are ignored. */
  async get(ctx: AppContext): Promise<Settings> {
    const settings: Record<string, unknown> = { ...DEFAULTS };
    for (const { key, value } of await this.repository(ctx).find()) if (key in DEFAULTS) settings[key] = value;
    return settings as Settings;
  }

  async update(ctx: AppContext, dto: UpdateSettings): Promise<void> {
    const rows = entries(dto);
    if (rows.length) await this.repository(ctx).upsert(rows, ["tenantId", "key"]);
  }
}
