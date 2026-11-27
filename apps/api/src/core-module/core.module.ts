import { LLMRunner } from "#src/core/llm/llm.runner.js";
import { PluginDriverRegistry, PluginManifestRegistry } from "#src/core/plugin/plugin.registry.js";
import { AgentRunner } from "#src/core/run/agent.runner.js";
import { ContextResolver } from "#src/core/run/resolvers/context.resolver.js";
import { HistoryResolver } from "#src/core/run/resolvers/history.resolver.js";
import { KnowledgeResolver } from "#src/core/run/resolvers/knowledge.resolver.js";
import { MemoryResolver } from "#src/core/run/resolvers/memory.resolver.js";
import { PluginResolver } from "#src/core/run/resolvers/plugin.resolver.js";
import { TargetResolver } from "#src/core/run/resolvers/target.resolver.js";
import { RunContextBuilder } from "#src/core/run/run-context.builder.js";
import { RunEvents } from "#src/core/run/run.events.js";
import { KnowledgeStore } from "#src/core/store/knowledge.store.js";
import { LLMConnectionStore } from "#src/core/store/llm-connection.store.js";
import { MemoryProfileStore } from "#src/core/store/memory-profile.store.js";
import { MessageStore } from "#src/core/store/message.store.js";
import { PluginConnectionStore } from "#src/core/store/plugin-connection.store.js";
import { RunStore } from "#src/core/store/run.store.js";
import { UsageStore } from "#src/core/store/usage.store.js";
import { LLMDriversModule } from "#src/drivers/llm/llm.module.js";
import { PluginDriversModule } from "#src/drivers/plugin/plugin.module.js";
import { Logger, Module } from "@nestjs/common";

import { factoryOf } from "./factory.js";
import { StoresModule } from "./stores/stores.module.js";

/**
 * Builds the core for the application: its stores on the database, its
 * resolvers and the agent runner. Core classes have no Nest decorators, so
 * factories build them. Only what the modules use is exported.
 */
@Module({
  imports: [LLMDriversModule, PluginDriversModule, StoresModule],
  providers: [
    RunEvents,
    factoryOf(HistoryResolver, [MessageStore]),
    factoryOf(
      PluginResolver,
      [PluginConnectionStore, PluginManifestRegistry, PluginDriverRegistry],
      new Logger(PluginResolver.name),
    ),
    factoryOf(ContextResolver, []),
    factoryOf(TargetResolver, [LLMConnectionStore]),
    factoryOf(MemoryResolver, [MemoryProfileStore], new Logger(MemoryResolver.name)),
    factoryOf(KnowledgeResolver, [KnowledgeStore], new Logger(KnowledgeResolver.name)),
    factoryOf(RunContextBuilder, [ContextResolver, MemoryResolver, KnowledgeResolver, TargetResolver]),
    factoryOf(
      AgentRunner,
      [RunEvents, HistoryResolver, PluginResolver, RunContextBuilder, MessageStore, RunStore, UsageStore, LLMRunner],
      new Logger(AgentRunner.name),
    ),
  ],
  exports: [AgentRunner, RunEvents],
})
export class CoreModule {}
