import { BaseEntity } from "@snipet/server-common";
import { Column, Entity } from "typeorm";

/** A workspace. Every tenant-owned row points at one; self-host has only DEFAULT_TENANT_ID. */
@Entity("tenants")
export class Tenant extends BaseEntity {
  @Column({ length: 255 })
  name: string;
}
