import type { App as AppContract } from "@snipet/shared";
import { Column, Entity } from "typeorm";

import { TenantEntity } from "#src/common/tenant/tenant-entity.js";

@Entity("apps")
export class App extends TenantEntity implements AppContract {
  @Column({ length: 255 })
  name: string;

  @Column({ type: "text", array: true, default: [] })
  allowedOrigins: string[];

  @Column({ default: false })
  allowAnonymous: boolean;
}
