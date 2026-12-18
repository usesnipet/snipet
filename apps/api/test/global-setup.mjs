import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

/**
 * The same environment everywhere, whatever the developer's .env says: the
 * suites only take its Postgres server, where each gets a database of its own
 * (see setup-env.mjs). Nothing here reaches Qdrant, mail or the network.
 *
 * jest-e2e.json's workerIdleMemoryLimit is there to give each suite a new
 * process, not to save memory: TypeORM's dynamic import stays tied to the first
 * suite that ran in the process, and fails in the next ones. So no --runInBand.
 */
export default function globalSetup() {
  const envFile = join(import.meta.dirname, "../../../.env");
  const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  const storageDir = mkdtempSync(join(tmpdir(), "snipet-e2e-"));

  Object.assign(process.env, {
    E2E_DATABASE_URL:
      process.env.DATABASE_URL ?? fileEnv.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/postgres",
    E2E_DATABASE_PREFIX: `snipet_e2e_${randomUUID().slice(0, 8)}_`,
    E2E_STORAGE_DIR: storageDir,
    DB_AUTO_MIGRATE: "true",
    PUBLIC_URL: "http://localhost:8852",
    WEB_URL: "http://localhost:8852",
    ROOT_USERNAME: "admin",
    ROOT_PASSWORD: "e2e-root-password",
    // Single tenant, unless a suite turns Enterprise on.
    EE_LICENSE_KEY: "",
    MANAGED_LLMS: "[]",
    QDRANT_URL: "http://127.0.0.1:9",
    SMTP_URL: "",
    OUTBOUND_ALLOWLIST: "127.0.0.0/8",
    MODEL_PRICES_URL: "http://127.0.0.1:9",
    STORAGE_DRIVER: "fs",
    STORAGE_FS_DIR: storageDir,
    CACHE_REDIS_ENABLED: "false",
  });
}
