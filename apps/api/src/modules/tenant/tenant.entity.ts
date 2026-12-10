import { storagePathTransformer } from "#src/infra/storage/utils.js";
import { BaseEntity } from "@snipet/server-common";
import { Column, Entity } from "typeorm";

import { Plan } from "@snipet/shared";

import type { Tenant } from "@snipet/shared";

/** Every tenant-owned row points at one; self-host has only DEFAULT_TENANT_ID. */
@Entity("tenants")
export class TenantEntity extends BaseEntity implements Tenant {
  @Column({ length: 255 })
  name: string;

  /** Stored as the file's path, read as its public URL. */
  @Column({ type: "text", nullable: true, transformer: storagePathTransformer })
  avatar: string | null;

  /** Whose limits apply; read only with a license key (self-host is never limited). Changed by hand until billing sets it. */
  @Column({ type: "varchar", length: 20, default: Plan.Free })
  plan: Plan;
}
