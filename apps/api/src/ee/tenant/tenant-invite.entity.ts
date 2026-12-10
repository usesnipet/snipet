import { Column, Entity, JoinColumn, ManyToOne, Unique } from "typeorm";

import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { TenantEntity } from "#src/modules/tenant/tenant.entity.js";

import type { AssignableRole } from "@snipet/shared";
import type { TenantInvite } from "@snipet/shared/ee";

/**
 * A pending invite. The emailed token names it, so revoking (deleting) it
 * voids the token; accepting deletes it too. One per email and tenant: a new
 * invite replaces the old one.
 */
@Entity("tenant_invites")
@Unique("UQ_tenant_invites_tenant_email", ["tenantId", "email"])
export class TenantInviteEntity extends TenantOwnedEntity implements TenantInvite {
  @ManyToOne(() => TenantEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "tenantId" })
  tenant?: TenantEntity;

  /** Lowercase. */
  @Column({ type: "varchar", length: 255 })
  email: string;

  @Column({ type: "varchar", length: 32 })
  role: AssignableRole;

  @Column({ type: "timestamptz" })
  expiresAt: Date;
}
