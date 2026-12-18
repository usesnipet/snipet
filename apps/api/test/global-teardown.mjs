import { rmSync } from "node:fs";
import pg from "pg";

/** Drops the databases this run's suites created, and their files. */
export default async function globalTeardown() {
  const adminUrl = new URL(process.env.E2E_DATABASE_URL);
  adminUrl.pathname = "/postgres";
  const client = new pg.Client(adminUrl.toString());
  await client.connect();
  try {
    const { rows } = await client.query("SELECT datname FROM pg_database WHERE starts_with(datname, $1)", [
      process.env.E2E_DATABASE_PREFIX,
    ]);
    for (const { datname } of rows) await client.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
  } finally {
    await client.end();
  }
  rmSync(process.env.E2E_STORAGE_DIR, { recursive: true, force: true });
}
