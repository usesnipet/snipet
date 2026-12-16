import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Column, Entity, JoinColumn, ManyToOne, Unique } from "typeorm";

import { AppEntity } from "../app/app.entity.js";

/**
 * A person outside Snipet who talks to an app's agent. Per app: the same
 * person in two apps is two rows.
 */
@Entity("end_users")
@Unique("UQ_end_users_app_external", ["appId", "externalId"])
export class EndUserEntity extends TenantOwnedEntity {
  @Column({ type: "uuid" })
  appId: string;

  @ManyToOne(() => AppEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: AppEntity;

  /** The id they have outside: the app backend's, the chat platform's, or a server-made one when anonymous. The API calls it externalUserId. */
  @Column({ type: "varchar", length: 255 })
  externalId: string;

  /** The last name the app token or the platform gave; null when none did. */
  @Column({ type: "text", nullable: true })
  name: string | null;
}
