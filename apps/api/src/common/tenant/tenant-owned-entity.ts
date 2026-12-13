import { BaseEntity } from "@snipet/server-common";
import { Column, ForeignKey } from "typeorm";

import { TenantEntity } from "#src/modules/tenant/tenant.entity.js";

/**
 * The tenant a self-hosted install runs as. Rows written before multi-tenancy
 * got it from the column default, so existing installs need no data migration.
 */
export const DEFAULT_TENANT_ID = "00000000-0000-0000-0000-000000000000";

/** Classes that declare a TenantColumn; their subclasses are tenant-owned too. */
const tenantOwnedClasses = new Set<unknown>();

/**
 * The `tenantId` column, for entities that can't extend TenantOwnedEntity (non-uuid
 * or custom keys). Marks the entity tenant-owned, so its queries are scoped, and
 * keys it to the tenant, so deleting a tenant deletes its rows.
 */
export const TenantColumn =
  (): PropertyDecorator =>
  (target, propertyKey): void => {
    tenantOwnedClasses.add(target.constructor);
    Column({ type: "uuid", default: DEFAULT_TENANT_ID })(target, propertyKey);
    ForeignKey(() => TenantEntity, { onDelete: "CASCADE" })(target, propertyKey);
  };

/** Whether rows of `target` belong to a tenant: it, or a class it extends, has a TenantColumn. */
export function isTenantOwned(target: unknown): boolean {
  for (let current = target; typeof current === "function"; current = Object.getPrototypeOf(current)) {
    if (tenantOwnedClasses.has(current)) return true;
  }
  return false;
}

/** Base of every tenant-owned table: new entities extend it so none is created without a tenant. */
export abstract class TenantOwnedEntity extends BaseEntity {
  @TenantColumn()
  tenantId: string;
}
