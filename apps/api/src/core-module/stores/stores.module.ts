import { LLMConnectionStore } from "#src/core/store/llm-connection.store.js";
import { MemoryProfileStore } from "#src/core/store/memory-profile.store.js";
import { MemoryStore } from "#src/core/store/memory.store.js";
import { MessageStore } from "#src/core/store/message.store.js";
import { PluginConnectionStore } from "#src/core/store/plugin-connection.store.js";
import { RunStore } from "#src/core/store/run.store.js";
import { UsageStore } from "#src/core/store/usage.store.js";
import { PluginConnectionTokenModule } from "#src/modules/plugin-connection/plugin-connection-token.module.js";
import { ModelPricesModule } from "#src/modules/usage/model-prices.module.js";
import { Module } from "@nestjs/common";

import { DatabaseLLMConnectionStore } from "./llm-connection.store.js";
import { Mem0MemoryStore } from "./mem0-memory.store.js";
import { DatabaseMemoryProfileStore } from "./memory-profile.store.js";
import { DatabaseMessageStore } from "./message.store.js";
import { DatabasePluginConnectionStore } from "./plugin-connection.store.js";
import { DatabaseRunStore } from "./run.store.js";
import { DatabaseUsageStore } from "./usage.store.js";

/**
 * The core's stores: each abstract store bound to its implementation. Imports
 * only small leaf modules, never a feature module, so features can import the
 * core without a cycle.
 */
@Module({
  imports: [ModelPricesModule, PluginConnectionTokenModule],
  providers: [
    { provide: MessageStore, useClass: DatabaseMessageStore },
    { provide: RunStore, useClass: DatabaseRunStore },
    { provide: UsageStore, useClass: DatabaseUsageStore },
    { provide: PluginConnectionStore, useClass: DatabasePluginConnectionStore },
    { provide: LLMConnectionStore, useClass: DatabaseLLMConnectionStore },
    { provide: MemoryStore, useClass: Mem0MemoryStore },
    { provide: MemoryProfileStore, useClass: DatabaseMemoryProfileStore },
  ],
  exports: [
    MessageStore,
    RunStore,
    UsageStore,
    PluginConnectionStore,
    LLMConnectionStore,
    MemoryStore,
    MemoryProfileStore,
  ],
})
export class StoresModule {}
