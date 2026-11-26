import { KnowledgeStore } from "#src/core/store/knowledge.store.js";
import { LLMConnectionStore } from "#src/core/store/llm-connection.store.js";
import { MemoryProfileStore } from "#src/core/store/memory-profile.store.js";
import { MessageStore } from "#src/core/store/message.store.js";
import { PluginConnectionStore } from "#src/core/store/plugin-connection.store.js";
import { RunStore } from "#src/core/store/run.store.js";
import { UsageStore } from "#src/core/store/usage.store.js";
import { PluginConnectionTokenModule } from "#src/modules/plugin-connection/plugin-connection-token.module.js";
import { KnowledgeModule } from "#src/modules/knowledge/knowledge.module.js";
import { ModelPricesModule } from "#src/modules/usage/model-prices.module.js";
import { Module } from "@nestjs/common";

import { DatabaseKnowledgeStore } from "./knowledge.store.js";
import { DatabaseLLMConnectionStore } from "./llm-connection.store.js";
import { DatabaseMemoryProfileStore } from "./memory-profile.store.js";
import { DatabaseMessageStore } from "./message.store.js";
import { DatabasePluginConnectionStore } from "./plugin-connection.store.js";
import { DatabaseRunStore } from "./run.store.js";
import { DatabaseUsageStore } from "./usage.store.js";

/**
 * The core's stores: each abstract store bound to its implementation. Imports
 * only small leaf modules, never a feature module, so features can import the
 * core without a cycle. KnowledgeModule is the exception: the search lives
 * there, and it must never import the core.
 */
@Module({
  imports: [ModelPricesModule, PluginConnectionTokenModule, KnowledgeModule],
  providers: [
    { provide: MessageStore, useClass: DatabaseMessageStore },
    { provide: RunStore, useClass: DatabaseRunStore },
    { provide: UsageStore, useClass: DatabaseUsageStore },
    { provide: PluginConnectionStore, useClass: DatabasePluginConnectionStore },
    { provide: LLMConnectionStore, useClass: DatabaseLLMConnectionStore },
    { provide: MemoryProfileStore, useClass: DatabaseMemoryProfileStore },
    { provide: KnowledgeStore, useClass: DatabaseKnowledgeStore },
  ],
  exports: [
    MessageStore,
    RunStore,
    UsageStore,
    PluginConnectionStore,
    LLMConnectionStore,
    MemoryProfileStore,
    KnowledgeStore,
  ],
})
export class StoresModule {}
