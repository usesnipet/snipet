import type { App } from "@snipet/shared";
import { Column, Entity } from "typeorm";

import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";

@Entity("apps")
export class AppEntity extends TenantOwnedEntity implements App {
  @Column({ length: 255 })
  name: string;

  @Column({ type: "text", array: true, default: [] })
  allowedOrigins: string[];

  @Column({ default: false })
  allowAnonymous: boolean;
}
