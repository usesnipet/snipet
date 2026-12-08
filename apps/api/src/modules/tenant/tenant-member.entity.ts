import type { Role, TenantMember as TenantMemberContract } from "@snipet/shared";
import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from "typeorm";

import type { Relation } from "typeorm";

import { TenantEntity } from "#src/common/tenant/tenant-entity.js";

import { User } from "../user/user.entity.js";

import { Tenant } from "./tenant.entity.js";

/**
 * A user's place in a tenant. The role lives here, so the same user can be admin in one tenant and not in another.
 * The database keeps one root per tenant.
 */
@Entity("tenant_members")
@Unique("UQ_tenant_members_tenant_user", ["tenantId", "userId"])
@Index("UQ_tenant_members_tenant_root", ["tenantId"], { unique: true, where: `"role" = 'root'` })
export class TenantMember extends TenantEntity implements TenantMemberContract {
  @ManyToOne(() => Tenant, { onDelete: "CASCADE" })
  @JoinColumn({ name: "tenantId" })
  tenant?: Tenant;

  @Index()
  @Column({ type: "uuid" })
  userId: string;

  @ManyToOne(() => User, (user) => user.memberships, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: Relation<User>;

  @Column({ type: "varchar", length: 32 })
  role: Role;
}
