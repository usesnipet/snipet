import { readdirSync } from "node:fs";
import { join } from "node:path";
import { getMetadataArgsStorage } from "typeorm";

const srcRoot = join(import.meta.dirname, "../..");

/** Tables shared by every workspace: users join workspaces through tenant_members. */
const GLOBAL_TABLES = ["users", "tenants"];

/**
 * Fails when a table has no tenantId, so a new entity can't ship without
 * tenant isolation. Reads the decorators, no database needed.
 */
describe("tenant isolation", () => {
  it("every entity has a tenantId column", async () => {
    const entityFiles = readdirSync(srcRoot, { recursive: true, encoding: "utf8" }).filter((file) =>
      file.endsWith(".entity.ts"),
    );
    for (const file of entityFiles) await import(join(srcRoot, file));

    const storage = getMetadataArgsStorage();
    const tables = storage.tables.filter(
      (table) => table.type === "regular" && typeof table.target === "function" && !GLOBAL_TABLES.includes(table.name!),
    );
    expect(tables.length).toBeGreaterThan(0);

    const tablesWithoutTenant = tables
      .filter((table) => {
        const entity = table.target as abstract new () => unknown;
        return !storage.columns.some(
          (column) =>
            column.propertyName === "tenantId" &&
            typeof column.target === "function" &&
            (column.target === entity || entity.prototype instanceof column.target),
        );
      })
      .map((table) => table.name);
    expect(tablesWithoutTenant).toEqual([]);
  });
});
