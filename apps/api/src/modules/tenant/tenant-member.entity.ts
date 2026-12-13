import type { Role, TenantMember } from "@snipet/shared";
import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from "typeorm";

import type { Relation } from "typeorm";

import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";

import { UserEntity } from "../user/user.entity.js";

import { TenantEntity } from "./tenant.entity.js";

/**
 * A user's place in a tenant. The role lives here, so the same user can be admin in one tenant and not in another.
 * The database keeps one root per tenant.
 */
@Entity("tenant_members")
@Unique("UQ_tenant_members_tenant_user", ["tenantId", "userId"])
@Index("UQ_tenant_members_tenant_root", ["tenantId"], { unique: true, where: `"role" = 'root'` })
export class TenantMemberEntity extends TenantOwnedEntity implements TenantMember {
  @ManyToOne(() => TenantEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "tenantId" })
  tenant?: TenantEntity;

  @Index()
  @Column({ type: "uuid" })
  userId: string;

  @ManyToOne(() => UserEntity, (user) => user.memberships, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: Relation<UserEntity>;

  @Column({ type: "varchar", length: 32 })
  role: Role;
}
