import { TenantEntity } from "#src/common/tenant/tenant-entity.js";
import { Column, Entity, Unique } from "typeorm";

/** One row per setting; the shape of each value is set by settingsSchema. */
@Entity("settings")
@Unique("UQ_settings_tenant_key", ["tenantId", "key"])
export class Setting extends TenantEntity {
  @Column({ length: 255 })
  key: string;

  @Column({ type: "jsonb" })
  value: unknown;
}
