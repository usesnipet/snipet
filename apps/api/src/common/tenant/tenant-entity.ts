import { BaseEntity } from "@snipet/server-common";
import { Column } from "typeorm";

/**
 * The tenant a self-hosted install runs as. Rows written before multi-tenancy
 * got it from the column default, so existing installs need no data migration.
 */
export const DEFAULT_TENANT_ID = "00000000-0000-0000-0000-000000000000";

/** The `tenantId` column, for entities that can't extend TenantEntity (non-uuid or custom keys). */
export const TenantColumn = (): PropertyDecorator => Column({ type: "uuid", default: DEFAULT_TENANT_ID });

/** Base of every tenant-owned table: new entities extend it so none is created without a tenant. */
export abstract class TenantEntity extends BaseEntity {
  @TenantColumn()
  tenantId: string;
}
