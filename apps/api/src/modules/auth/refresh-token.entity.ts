import { Column, CreateDateColumn, Entity, ForeignKey, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";

import { Tenant } from "../tenant/tenant.entity.js";

import { User } from "../user/user.entity.js";

/**
 * Opaque refresh tokens, stored as SHA-256 hashes. Single use: refreshing
 * revokes the token it was given.
 */
@Entity("refresh_tokens")
export class RefreshToken {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Index()
  @Column({ type: "uuid" })
  userId: string;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  user?: User;

  /**
   * The tenant the session is in, so a refresh stays in it. Not tenant-owned: the token belongs to the user,
   * so a deleted tenant only clears it, and the next refresh moves to another of the user's tenants.
   */
  @Column({ type: "uuid", nullable: true })
  @ForeignKey(() => Tenant, { onDelete: "SET NULL" })
  tenantId: string | null;

  @Column({ unique: true })
  hash: string;

  @Column({ type: "timestamptz" })
  expiresAt: Date;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;

  @Column({ type: "timestamptz", nullable: true })
  revokedAt: Date | null;
}
