import { randomUUID } from "node:crypto";

// Per suite, before it imports the API, which creates and migrates it on boot:
// suites run at the same time, and a boot closes the runs it finds unfinished.
const databaseUrl = new URL(process.env.E2E_DATABASE_URL);
databaseUrl.pathname = `/${process.env.E2E_DATABASE_PREFIX}${randomUUID().slice(0, 8)}`;
process.env.DATABASE_URL = databaseUrl.toString();
