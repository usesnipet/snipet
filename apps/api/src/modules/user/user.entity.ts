import type { User } from "@snipet/shared";
import { Column, Entity, OneToMany } from "typeorm";

import type { Relation } from "typeorm";

import { BaseEntity } from "@snipet/server-common";

import { TenantMemberEntity } from "../tenant/tenant-member.entity.js";

/** A person, global across tenants: what they can do in each one is in their TenantMemberEntity row. */
@Entity("users")
export class UserEntity extends BaseEntity implements User {
  /** Login handle, case-sensitive. */
  @Column({ unique: true })
  username: string;

  /** Also accepted as the login. Optional on self-host, where the admin creates users. */
  @Column({ type: "varchar", length: 255, unique: true, nullable: true })
  email: string | null;

  @Column({ type: "timestamptz", nullable: true })
  emailVerifiedAt: Date | null;

  @Column()
  name: string;

  /** bcrypt hash. select: false keeps it out of every query unless asked for. */
  @Column({ select: false })
  password: string;

  @OneToMany(() => TenantMemberEntity, (member) => member.user)
  memberships?: Relation<TenantMemberEntity[]>;
}
