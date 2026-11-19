import { RunEvents } from "#src/core/run/run.events.js";
import { LLMConnectionStore } from "#src/core/store/llm-connection.store.js";
import { MemoryStore } from "#src/core/store/memory.store.js";
import { MessageStore } from "#src/core/store/message.store.js";
import { PluginConnectionStore } from "#src/core/store/plugin-connection.store.js";
import { RunStore } from "#src/core/store/run.store.js";
import { UsageStore } from "#src/core/store/usage.store.js";
import { AgentRun } from "#src/modules/agent-run/agent-run.entity.js";
import { AgentMessage } from "#src/modules/agent-session/agent-message.entity.js";
import { LlmConnection } from "#src/modules/llm-connection/llm-connection.entity.js";
import { PluginConnection } from "#src/modules/plugin-connection/plugin-connection.entity.js";
import { PluginConnectionModule } from "#src/modules/plugin-connection/plugin-connection.module.js";
import { UsageRecord } from "#src/modules/usage/usage-record.entity.js";
import { UsageModule } from "#src/modules/usage/usage.module.js";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { DatabaseLLMConnectionStore } from "./llm-connection.store.js";
import { Mem0MemoryStore } from "./mem0-memory.store.js";
import { DatabaseMessageStore } from "./message.store.js";
import { DatabasePluginConnectionStore } from "./plugin-connection.store.js";
import { DatabaseRunStore } from "./run.store.js";
import { DatabaseUsageStore } from "./usage.store.js";

/**
 * Builds the core for the application: its stores on the database, its
 * resolvers and the agent runner. Core classes have no Nest decorators, so
 * factories build them. Only what the modules use is exported.
 */
@Module({
  imports: [
    UsageModule,
    PluginConnectionModule,
    TypeOrmModule.forFeature([AgentRun, AgentMessage, PluginConnection, LlmConnection, UsageRecord]),
  ],
  providers: [
    RunEvents,
    { provide: MessageStore, useClass: DatabaseMessageStore },
    { provide: RunStore, useClass: DatabaseRunStore },
    { provide: UsageStore, useClass: DatabaseUsageStore },
    { provide: PluginConnectionStore, useClass: DatabasePluginConnectionStore },
    { provide: LLMConnectionStore, useClass: DatabaseLLMConnectionStore },
    { provide: MemoryStore, useClass: Mem0MemoryStore },
  ],
  exports: [MessageStore, RunStore, UsageStore, PluginConnectionStore, LLMConnectionStore, MemoryStore],
})
export class StoresModule {}
