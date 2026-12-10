import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, Unique } from "typeorm";

/** One row per setting; the shape of each value is set by settingsSchema. */
@Entity("settings")
@Unique("UQ_settings_tenant_key", ["tenantId", "key"])
export class SettingEntity extends TenantOwnedEntity {
  @Column({ length: 255 })
  key: string;

  @Column({ type: "jsonb" })
  value: unknown;
}
