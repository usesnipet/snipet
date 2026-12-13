import type { JsonObject } from "@snipet/shared";
import type { HookName } from "@snipet/shared/core";
import type { Agent, AgentLLM, AgentKnowledgeBase, AgentPluginConnection } from "@snipet/shared";
import { sealConfig } from "#src/infra/database/seal-config.js";
import { storagePathTransformer } from "#src/infra/storage/utils.js";
import { TenantColumn, TenantOwnedEntity } from "#src/common/tenant/tenant-owned-entity.js";
import {
  AfterLoad,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

import { KnowledgeBaseEntity } from "../knowledge/base/knowledge-base.entity.js";
import { LlmConnectionEntity } from "../llm-connection/llm-connection.entity.js";
import { PluginConnectionEntity } from "../plugin-connection/plugin-connection.entity.js";

@Entity("agents")
export class AgentEntity extends TenantOwnedEntity implements Agent {
  @Column({ length: 255 })
  name: string;

  @Column({ type: "text", default: "" })
  description: string;

  /** Stored as the file's path, read as its public URL. */
  @Column({ type: "text", nullable: true, transformer: storagePathTransformer })
  avatar: string | null;

  @Column({ type: "text", default: "" })
  systemPrompt: string;

  @Column({ type: "int", default: 20 })
  maxTurns: number;

  /** How many of the session's previous runs the models see, besides the current one. */
  @Column({ type: "int", default: 10 })
  historyRuns: number;

  @Column({ default: true })
  enabled: boolean;

  @OneToMany(() => AgentLLMEntity, (llm) => llm.agent, { eager: true, cascade: ["insert"] })
  llms: AgentLLMEntity[];

  @OneToMany(() => AgentPluginConnectionEntity, (grant) => grant.agent, { eager: true, cascade: ["insert"] })
  pluginConnections: AgentPluginConnectionEntity[];

  @OneToMany(() => AgentKnowledgeBaseEntity, (link) => link.agent, { eager: true, cascade: ["insert"] })
  knowledgeBases: AgentKnowledgeBaseEntity[];

  /** Puts llms in the order they run and plugins by position; eager relations load unordered. */
  @AfterLoad()
  sortByOrder() {
    this.llms?.sort((a, b) => a.order - b.order);
    this.pluginConnections?.sort((a, b) => a.position - b.position);
  }
}

@Entity("agent_llms")
export class AgentLLMEntity implements AgentLLM {
  @TenantColumn()
  tenantId: string;

  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, (agent) => agent.llms, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @Column({ type: "int" })
  order: number;

  /** The model's key within the connection's llm; it may itself contain "/". */
  @Column({ length: 255 })
  model: string;

  /** Deleting the connection removes this LLM from the agent. */
  @Column({ type: "uuid" })
  connectionId: string;

  @ManyToOne(() => LlmConnectionEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "connectionId" })
  connection?: LlmConnectionEntity;
}

@Entity("agent_plugin_connections")
@Unique(["agentId", "pluginConnectionId"])
export class AgentPluginConnectionEntity extends TenantOwnedEntity implements AgentPluginConnection {
  @Column({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, (agent) => agent.pluginConnections, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @Column({ type: "uuid" })
  pluginConnectionId: string;

  @ManyToOne(() => PluginConnectionEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "pluginConnectionId" })
  pluginConnection?: PluginConnectionEntity;

  /** Names of the tools the agent can call; a tool added by a later sync stays off until selected. */
  @Column({ type: "text", array: true, default: [] })
  tools: string[];

  @Column({ type: "int", default: 0 })
  position: number;

  /** Sealed whole, like connection configs: settings may hold secrets. */
  @Column({ type: "text", nullable: true, transformer: sealConfig })
  settings: JsonObject;

  @Column({ type: "text", array: true, default: [] })
  disabledHooks: HookName[];
}

/** Deleting the agent or the knowledge base removes the link. */
@Entity("agent_knowledge_bases")
export class AgentKnowledgeBaseEntity implements AgentKnowledgeBase {
  @TenantColumn()
  tenantId: string;

  @PrimaryColumn({ type: "uuid" })
  agentId: string;

  @ManyToOne(() => AgentEntity, (agent) => agent.knowledgeBases, { onDelete: "CASCADE" })
  @JoinColumn({ name: "agentId" })
  agent?: AgentEntity;

  @PrimaryColumn({ type: "uuid" })
  knowledgeBaseId: string;

  @ManyToOne(() => KnowledgeBaseEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "knowledgeBaseId" })
  knowledgeBase?: KnowledgeBaseEntity;
}
