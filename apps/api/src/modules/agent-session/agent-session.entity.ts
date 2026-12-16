import type { AgentSession } from "@snipet/shared";
import { TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { AgentEntity } from "../agent/agent.entity.js";
import { AppEntity } from "../app/app.entity.js";
import { EndUserEntity } from "../end-user/end-user.entity.js";
import { UserEntity } from "../user/user.entity.js";

@Entity("agent_sessions")
@Index(["appId", "endUserId"])
@Index("UQ_agent_sessions_chat", ["appId", "agentId", "chatId"], { unique: true, where: `"chatId" IS NOT NULL` })
@Check("CHK_agent_sessions_owner", `("userId" IS NULL) <> ("appId" IS NULL)`)
@Check("CHK_agent_sessions_end_user", `"endUserId" IS NULL OR "appId" IS NOT NULL`)
@Check("CHK_agent_sessions_chat", `"chatId" IS NULL OR ("appId" IS NOT NULL AND "endUserId" IS NULL)`)
export class AgentSessionEntity extends TenantOwnedEntity implements AgentSession {
  @Index()
  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @Index()
  @Column({ type: "uuid", nullable: true })
  userId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: UserEntity;

  @Column({ type: "uuid", nullable: true })
  appId: string | null;

  @ManyToOne(() => AppEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "appId" })
  app?: AppEntity;

  /** The app's end user; null when the session is the app's own, or a chat's, which everyone in it shares. */
  @Index()
  @Column({ type: "uuid", nullable: true })
  endUserId: string | null;

  @ManyToOne(() => EndUserEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "endUserId" })
  endUser?: EndUserEntity;

  /** The chat platform's id of the chat (a direct message, a server channel): one session each per agent. */
  @Column({ type: "varchar", length: 255, nullable: true })
  chatId: string | null;

  /** Not stored: the end user's externalId, filled by AgentSessionService for the API's response. */
  externalUserId: string | null;

  @Column({ length: 255 })
  title: string;
}
