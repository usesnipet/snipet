import type { ApiKey } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { AppEntity } from "../app/app.entity.js";

@Entity("api_keys")
export class ApiKeyEntity extends TenantOwnedEntity implements ApiKey {
  @Index()
  @Column({ type: "uuid" })
  appId: string;

  @ManyToOne(() => AppEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: AppEntity;

  @Column({ length: 255 })
  name: string;

  @Column({ unique: true })
  keyId: string;

  /** SHA-256 of the key. select: false keeps it out of every query unless asked for. */
  @Column({ unique: true, select: false })
  hash?: string;

  @Column({ default: true })
  active: boolean;

  @Column({ type: "timestamptz", nullable: true })
  expiresAt: Date | null;
}
