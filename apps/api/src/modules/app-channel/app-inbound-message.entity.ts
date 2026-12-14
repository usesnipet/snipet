import { CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { TenantColumn } from "#src/common/tenant/tenant-owned-entity.js";

import { AppEntity } from "../app/app.entity.js";

/**
 * A chat platform message already taken, by the platform's id: platforms
 * deliver a message again when a webhook call is slow or fails, and each copy
 * would get its own run and reply. Kept a few days, while a copy can still come.
 */
@Entity("app_inbound_messages")
export class AppInboundMessageEntity {
  @TenantColumn()
  tenantId: string;

  @PrimaryColumn({ type: "uuid" })
  appId: string;

  @ManyToOne(() => AppEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: AppEntity;

  @PrimaryColumn({ type: "varchar", length: 255 })
  providerMessageId: string;

  @Index()
  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
