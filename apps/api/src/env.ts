import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import z from "zod";

/**
 * Monorepo root .env (same depth from src/ and dist/). Vars already set in
 * the environment win; the file is optional (e.g. in production).
 */
const rootEnvFile = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnvFile)) {
  // Not process.loadEnvFile: it writes the real process.env, which jest sandboxes.
  for (const [key, value] of Object.entries(parseEnv(readFileSync(rootEnvFile, "utf8")))) {
    process.env[key] ??= value;
  }
}

const envSchema = z
  .object({
    PORT: z.coerce.number().int().default(8852),
    // Base URL the server is reached at, used to build public file URLs.
    // Defaults to http://localhost:$PORT.
    PUBLIC_URL: z
      .url()
      .optional()
      .transform((v) => v?.replace(/\/+$/, "")),

    // Base URL of the web app, where the OAuth callback sends the user back.
    // Defaults to PUBLIC_URL (the API serves the web build); in dev, the Vite server.
    WEB_URL: z
      .url()
      .optional()
      .transform((v) => v?.replace(/\/+$/, "")),

    // The built web app, served when it holds an index.html. Defaults to
    // apps/web/dist (same depth from src/ and dist/).
    WEB_DIR: z.string().default(resolve(import.meta.dirname, "../../web/dist")),

    DATABASE_URL: z.string().default("postgresql://postgres:postgres@localhost:5432/postgres"),
    DB_AUTO_MIGRATE: z.stringbool().default(true),
    // Knowledge base chunks and their vectors; one collection per knowledge base.
    QDRANT_URL: z.url().default("http://localhost:6333"),
    QDRANT_API_KEY: z.string().optional(),
    KNOWLEDGE_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
    // Extraction lanes, "<max MB>:<loops>" from small to large files: each loop takes files up to its
    // lane's size, so the memory parsers hold is at most sum(max MB * loops) times their overhead per
    // worker. Unknown sizes go to the last lane, which must take KNOWLEDGE_MAX_FILE_MB.
    KNOWLEDGE_EXTRACT_LANES: z
      .string()
      .default("5:6,25:2,50:1")
      .transform((value, ctx) => {
        const lanes = value.split(",").map((lane) => {
          const [maxMb, loops] = lane.split(":").map(Number);
          return { maxMb, loops };
        });
        const isValid = lanes.every(
          ({ maxMb, loops }, i) =>
            maxMb > 0 && Number.isInteger(loops) && loops > 0 && (i === 0 || maxMb > lanes[i - 1].maxMb),
        );
        if (!isValid)
          ctx.addIssue({ code: "custom", message: `"${value}" isn't "<max MB>:<loops>,..." by growing size` });
        return lanes;
      }),
    // Documents whose chunks are embedded at once per worker; bound by the embedding provider, not memory.
    KNOWLEDGE_EMBED_CONCURRENCY: z.coerce.number().int().positive().default(4),
    // Most documents of one tenant in each indexing stage at once, across workers; unset for no cap (self-host).
    KNOWLEDGE_TENANT_CONCURRENCY: z.coerce.number().int().positive().optional(),
    // Sources synced at once per worker.
    KNOWLEDGE_SYNC_CONCURRENCY: z.coerce.number().int().positive().default(2),
    KNOWLEDGE_MAX_FILE_MB: z.coerce.number().positive().default(50),

    // api serves HTTP and keeps chat platforms' connections (Discord) open, worker runs the background jobs,
    // all runs both: the API here, the worker in a child process.
    ROLE: z.enum(["api", "worker", "all"]).default("all"),

    JWT_SECRET: z.string().min(32).default("change-me"),
    JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(900), // 15 minutes
    REFRESH_TOKEN_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(2_592_000), // 30 days

    ENCRYPTION_KEY: z
      .string()
      .default("Y2opZ3fylU+VmHmdi9qSmJwdCGZbOHQ46WR1AgP21VU=")
      .transform((v) => Buffer.from(v, "base64"))
      .refine((b) => b.length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),

    // Enterprise features (src/ee): a license key signed by Snipet, verified offline at boot (src/ee/license).
    EE_LICENSE_KEY: z.string().optional(),
    // Outgoing email, e.g. smtps://user:pass@smtp.example.com:465. Unset, emails are logged instead.
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default("Snipet <no-reply@localhost>"),

    // First admin, created when the users table is empty; both are required then.
    ROOT_USERNAME: z.string().optional(),
    ROOT_PASSWORD: z.union([z.literal(""), z.string()]).optional(),

    // Plugin manifests (*.json). Defaults to apps/api/plugins (same depth from src/ and dist/).
    PLUGINS_DIR: z.string().default(resolve(import.meta.dirname, "../plugins")),
    LLMS_DIR: z.string().default(resolve(import.meta.dirname, "../llms")),

    // LiteLLM's model price list: the copy in the repo, replaced by the latest one
    // on boot and every midnight. Same depth from src/ and dist/.
    MODEL_PRICES_FILE: z.string().default(resolve(import.meta.dirname, "../data/model_prices.json")),
    MODEL_PRICES_URL: z
      .url()
      .default("https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"),

    // Hosts (name or IP) and CIDRs that connections may reach although they
    // aren't public, comma-separated, e.g. adding "10.0.0.0/8". Everything else
    // non-public (cloud metadata included) is refused. The default lets a
    // self-hosted install reach a local Ollama or LM Studio, from the host or
    // from Docker; set it empty to refuse every non-public address.
    OUTBOUND_ALLOWLIST: z
      .string()
      .default("localhost,127.0.0.0/8,::1,host.docker.internal")
      .transform((v) =>
        v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),

    // CACHE
    CACHE_TTL_MS: z.coerce.number().int().positive().default(60_000), // 1 minute

    CACHE_REDIS_ENABLED: z.stringbool().default(false),
    CACHE_REDIS_URL: z.url().optional(),

    CACHE_MEMORY_ENABLED: z.stringbool().default(true),
    CACHE_MEMORY_LRU_SIZE: z.coerce.number().int().positive().default(5000),
    CACHE_MEMORY_SWEEP_MS: z.coerce.number().int().positive().default(300_000), // 5 minutes

    // Where uploaded files (e.g. agent avatars) live: the local filesystem or an
    // S3 / S3-compatible bucket.
    STORAGE_DRIVER: z.enum(["fs", "s3"]).default("fs"),
    // Defaults to apps/api/storage (same depth from src/ and dist/).
    STORAGE_FS_DIR: z.string().default(resolve(import.meta.dirname, "../storage")),
    STORAGE_S3_ENDPOINT: z.string().optional(), // empty means AWS S3
    STORAGE_S3_REGION: z.string().default("us-east-1"),
    STORAGE_S3_BUCKET: z.string().optional(),
    STORAGE_S3_PREFIX: z.string().default(""),
    STORAGE_S3_ACCESS_KEY_ID: z.string().optional(),
    STORAGE_S3_SECRET_ACCESS_KEY: z.string().optional(),
    STORAGE_S3_FORCE_PATH_STYLE: z.stringbool().default(false),

    // Origins allowed to call the API from a browser (the widget's host pages),
    // comma-separated; "*" allows any. Unset disables CORS.
    CORS_ORIGINS: z
      .string()
      .optional()
      .transform((v) =>
        v === "*"
          ? true
          : v
              ?.split(",")
              .map((o) => o.trim())
              .filter(Boolean),
      ),

    // Express "trust proxy": set behind a reverse proxy so the client IP (used by
    // rate limits) comes from X-Forwarded-For. A hop count, "true", or a list of
    // proxy addresses/subnets. Unset trusts none.
    TRUST_PROXY: z
      .string()
      .optional()
      .transform((v) => (v === "true" ? true : v === "false" ? false : v && /^\d+$/.test(v) ? Number(v) : v)),

    // New anonymous end users one IP can create per hour (refreshes don't count).
    ANONYMOUS_SIGNUPS_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(30),
    // Account emails (signup, verification resend) one IP can trigger per hour.
    ACCOUNT_EMAILS_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(10),
    // Agent runs one app end user (app token or chat platform) can start per minute.
    AGENT_RUNS_PER_END_USER_PER_MINUTE: z.coerce.number().int().positive().default(10),
    // Runs a chat platform app (Telegram, Discord) can have going at once, whoever started them.
    CONCURRENT_CHAT_RUNS_PER_APP: z.coerce.number().int().positive().default(20),
    // Requests one caller (user, API key, app end user, or IP when anonymous) can make per minute, on any route.
    REQUESTS_PER_CALLER_PER_MINUTE: z.coerce.number().int().positive().default(300),

    // LLMs the platform pays for, given to every new Cloud tenant as managed connections, with a basic agent on the
    // first one. JSON array of { name, llmKey, config, models }: config is the llm's connection config (its API key),
    // never stored per tenant; models are the only keys the tenant may use, each needing a price in the price list
    // (an unpriced model would escape the plan's managedCreditsUsd). Unset, none.
    MANAGED_LLMS: z
      .string()
      .default("[]")
      .transform((v) => JSON.parse(v) as unknown)
      .pipe(
        z.array(
          z.object({
            name: z.string().min(1),
            llmKey: z.string().min(1),
            config: z.record(z.string(), z.unknown()),
            models: z.array(z.string().min(1)).min(1),
          }),
        ),
      ),

    // Set on release builds.
    APP_VERSION: z.string().default("dev"),
  })
  .refine((e) => e.STORAGE_DRIVER !== "s3" || e.STORAGE_S3_BUCKET, {
    message: "STORAGE_S3_BUCKET is required when STORAGE_DRIVER=s3",
    path: ["STORAGE_S3_BUCKET"],
  })
  .refine((e) => e.KNOWLEDGE_EXTRACT_LANES.at(-1)!.maxMb >= e.KNOWLEDGE_MAX_FILE_MB, {
    message: "the last KNOWLEDGE_EXTRACT_LANES lane must take files up to KNOWLEDGE_MAX_FILE_MB",
    path: ["KNOWLEDGE_EXTRACT_LANES"],
  })
  .refine((e) => !e.CACHE_REDIS_ENABLED || e.CACHE_REDIS_URL, {
    message: "CACHE_REDIS_URL is required when CACHE_REDIS_ENABLED=true",
    path: ["CACHE_REDIS_URL"],
  })
  .transform((e) => {
    const publicUrl = e.PUBLIC_URL ?? `http://localhost:${e.PORT}`;
    return {
      ...e,
      PUBLIC_URL: publicUrl,
      WEB_URL: e.WEB_URL ?? publicUrl,
    };
  });

export const env = envSchema.parse(process.env);
