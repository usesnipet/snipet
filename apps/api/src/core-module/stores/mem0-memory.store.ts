import { CoreContext } from "#src/core/context.js";
import { CoreError, CoreErrorCode } from "#src/core/error.js";
import {
  ALL_SCOPES,
  MemoryEntry,
  MemoryScope,
  MemorySearchOptions,
  MemoryStore,
  MemoryTarget,
} from "#src/core/store/memory.store.js";
import { env } from "#src/env.js";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";

import type { Memory as Mem0Memory, MemoryItem as Mem0MemoryItem } from "mem0ai/oss";

/**
 * The core's MemoryStore on Mem0. Every scope is a Mem0 `user_id` key built
 * from the target: `agent:<id>`, and the user's under it
 * (`agent:<id>:app:<id>:user:<ext>`, `agent:<id>:user:<id>`), so each agent
 * keeps its own memories of a user, like the fixed memory. Mem0's
 * own agent_id isn't used: OSS filters it as a plain payload field and requires
 * a user/agent/run id on every call anyway.
 */
@Injectable()
export class Mem0MemoryStore extends MemoryStore implements OnModuleInit {
  private readonly logger = new Logger(Mem0MemoryStore.name);
  /** Null while MEMORY_ENABLED is off. */
  private memory: Mem0Memory | null = null;

  get enabled(): boolean {
    return this.memory !== null;
  }

  async onModuleInit(): Promise<void> {
    if (!env.MEMORY_ENABLED) return;
    // Mem0 reads this when its module loads, hence the dynamic import below.
    process.env.MEM0_TELEMETRY ??= "false";
    const { Memory } = await import("mem0ai/oss");
    const provider = { apiKey: env.MEMORY_MEM0_API_KEY, url: env.MEMORY_MEM0_URL, baseURL: env.MEMORY_MEM0_URL };
    this.memory = new Memory({
      embedder: {
        provider: env.MEMORY_MEM0_PROVIDER,
        config: { ...provider, model: env.MEMORY_MEM0_EMBEDDER_MODEL, embeddingDims: env.MEMORY_MEM0_EMBEDDING_DIMS },
      },
      // Only used by Mem0's inferred adds; the memory pipeline extracts facts itself.
      llm: { provider: env.MEMORY_MEM0_PROVIDER, config: { ...provider, model: env.MEMORY_MEM0_LLM_MODEL } },
      vectorStore: {
        provider: "pgvector",
        config: {
          connectionString: env.MEMORY_MEM0_DATABASE_URL,
          collectionName: "memories",
          embeddingModelDims: env.MEMORY_MEM0_EMBEDDING_DIMS,
          hnsw: true,
        },
      },
      // Mem0's history is a SQLite file; the source runs are the audit trail.
      disableHistory: true,
    });
    this.logger.log(`memory enabled (${env.MEMORY_MEM0_PROVIDER})`);
  }

  async search(
    ctx: CoreContext,
    target: MemoryTarget,
    { scopes = ALL_SCOPES, limit = 10, query }: MemorySearchOptions,
  ): Promise<MemoryEntry[]> {
    const memory = this.memory;
    if (!memory) return [];
    // One search per scope: a single filter can't OR across user_id keys.
    const perScope = await Promise.all(
      this.keysOf(ctx, target, scopes).map(async ([scope, key]) => {
        const { results } = await memory.search(query, { filters: { user_id: key }, topK: limit });
        return results.map((item) => this.toEntry(ctx, item, scope));
      }),
    );

    // ponytail: plain similarity sort; add recency/confidence and the scope priority when ranking needs it.
    return perScope
      .flat()
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, limit);
  }

  async add(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope, text: string): Promise<MemoryEntry[]> {
    const { results } = await this.client(ctx).add(text, {
      userId: this.keyOf(ctx, target, scope),
      infer: false,
      metadata: { scope },
    });
    return results.map((item) => this.toEntry(ctx, item, scope));
  }

  async list(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope): Promise<MemoryEntry[]> {
    const { results } = await this.client(ctx).getAll({ filters: { user_id: this.keyOf(ctx, target, scope) } });
    return results.map((item) => this.toEntry(ctx, item, scope));
  }

  async delete(ctx: CoreContext, target: MemoryTarget, memoryId: string): Promise<void> {
    const client = this.client(ctx);
    const item = await client.get(memoryId);
    // get() returns the item's user_id, though MemoryItem doesn't declare it.
    const ownerKey = item && "user_id" in item ? item.user_id : null;
    const owned = this.keysOf(ctx, target, ALL_SCOPES).some(([, key]) => key === ownerKey);
    if (!owned) throw new CoreError(CoreErrorCode.NOT_FOUND, "memory not found");
    await client.delete(memoryId);
  }

  async clear(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope): Promise<void> {
    await this.client(ctx).deleteAll({ userId: this.keyOf(ctx, target, scope) });
  }

  /** The Mem0 client; MEMORY_DISABLED (503) while memory is off. */
  private client(_ctx: CoreContext): Mem0Memory {
    if (!this.memory) throw new CoreError(CoreErrorCode.MEMORY_DISABLED, "memory is disabled");
    return this.memory;
  }

  /** The Mem0 key of one scope; throws when the target lacks it, a caller bug. */
  private keyOf(ctx: CoreContext, target: MemoryTarget, scope: MemoryScope): string {
    const found = this.keysOf(ctx, target, [scope])[0];
    if (!found) throw new Error(`a session without ${scope} has no ${scope} memory`);
    return found[1];
  }

  /** The Mem0 keys of the scopes the target has: no user scope for an API key call without an end user. */
  private keysOf(_ctx: CoreContext, target: MemoryTarget, scopes: MemoryScope[]): [MemoryScope, string][] {
    const { agentId, appId, userId, externalUserId } = target;
    const agent = `agent:${agentId}`;
    const user = appId ? (externalUserId ? `app:${appId}:user:${externalUserId}` : null) : `user:${userId}`;
    const keys: Record<MemoryScope, string | null> = {
      [MemoryScope.USER]: user && `${agent}:${user}`,
      [MemoryScope.AGENT]: agent,
    };
    return scopes.flatMap((scope) => (keys[scope] ? [[scope, keys[scope]] as [MemoryScope, string]] : []));
  }

  /** A Mem0 item as a MemoryEntry of `scope`. */
  private toEntry(_ctx: CoreContext, item: Mem0MemoryItem, scope: MemoryScope): MemoryEntry {
    return { id: item.id, text: item.memory, scope, score: item.score, createdAt: item.createdAt };
  }
}
