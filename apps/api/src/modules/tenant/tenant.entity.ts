import { storagePathTransformer } from "#src/infra/storage/utils.js";
import { BaseEntity } from "@snipet/server-common";
import { Column, Entity } from "typeorm";

import type { Tenant as TenantContract } from "@snipet/shared";

/** Every tenant-owned row points at one; self-host has only DEFAULT_TENANT_ID. */
@Entity("tenants")
export class Tenant extends BaseEntity implements TenantContract {
  @Column({ length: 255 })
  name: string;

  /** Stored as the file's path, read as its public URL. */
  @Column({ type: "text", nullable: true, transformer: storagePathTransformer })
  avatar: string | null;
}
