import type { User as UserContract } from "@snipet/shared";
import { Column, Entity, OneToMany } from "typeorm";

import type { Relation } from "typeorm";

import { BaseEntity } from "@snipet/server-common";

import { TenantMember } from "../tenant/tenant-member.entity.js";

/**
 * A person, global across workspaces: what they can do in each one is in
 * their TenantMember row. The contract's `role` is the one in the request's workspace.
 */
@Entity("users")
export class User extends BaseEntity implements Omit<UserContract, "role"> {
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

  @OneToMany(() => TenantMember, (member) => member.user)
  memberships?: Relation<TenantMember[]>;
}
