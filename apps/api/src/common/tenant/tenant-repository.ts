import { NotFoundException } from "@nestjs/common";
import { entityLabel } from "@snipet/server-common";
import { In, Not, Repository } from "typeorm";

import { isTenantOwned } from "./tenant-owned-entity.js";

import type {
  DeepPartial,
  DeleteResult,
  EntityMetadata,
  FindManyOptions,
  FindOneOptions,
  FindOptionsWhere,
  InsertResult,
  ObjectLiteral,
  SaveOptions,
  UpdateResult,
} from "typeorm";
import type { QueryDeepPartialEntity } from "typeorm/query-builder/QueryPartialEntity.js";

type Where<T> = FindOptionsWhere<T> | FindOptionsWhere<T>[];

/** Ids a write points at, per referenced entity, to check they're in the tenant. */
type References = Map<EntityMetadata, Set<unknown>>;

const isId = (value: unknown): boolean =>
  typeof value === "string" || typeof value === "number" || value instanceof Date;

/**
 * A repository confined to one tenant: reads, updates and deletes only match
 * its rows; inserts and saves are stamped with it, cascaded children included,
 * and refused when they point at another tenant's rows.
 *
 * Not covered: `createQueryBuilder()` and `query()` run unscoped. Scope a query
 * builder with `ctx.scopeQuery(qb)`, and put the tenant in raw SQL yourself.
 */
export class TenantRepository<T extends ObjectLiteral> extends Repository<T> {
  constructor(
    repository: Repository<T>,
    private readonly tenantId: string,
  ) {
    super(repository.target, repository.manager, repository.queryRunner);
  }

  override find(options?: FindManyOptions<T>): Promise<T[]> {
    return super.find(this.scopeOptions(options));
  }

  override findBy(where: Where<T>): Promise<T[]> {
    return super.findBy(this.scope(where));
  }

  override findAndCount(options?: FindManyOptions<T>): Promise<[T[], number]> {
    return super.findAndCount(this.scopeOptions(options));
  }

  override findAndCountBy(where: Where<T>): Promise<[T[], number]> {
    return super.findAndCountBy(this.scope(where));
  }

  override findOne(options: FindOneOptions<T>): Promise<T | null> {
    return super.findOne(this.scopeOptions(options));
  }

  override findOneBy(where: Where<T>): Promise<T | null> {
    return super.findOneBy(this.scope(where));
  }

  override findOneOrFail(options: FindOneOptions<T>): Promise<T> {
    return super.findOneOrFail(this.scopeOptions(options));
  }

  override findOneByOrFail(where: Where<T>): Promise<T> {
    return super.findOneByOrFail(this.scope(where));
  }

  override count(options?: FindManyOptions<T>): Promise<number> {
    return super.count(this.scopeOptions(options));
  }

  override countBy(where: Where<T>): Promise<number> {
    return super.countBy(this.scope(where));
  }

  override exists(options?: FindManyOptions<T>): Promise<boolean> {
    return super.exists(this.scopeOptions(options));
  }

  override existsBy(where: Where<T>): Promise<boolean> {
    return super.existsBy(this.scope(where));
  }

  override async update(criteria: unknown, partial: QueryDeepPartialEntity<T>): Promise<UpdateResult> {
    await this.checkReferences(this.collectReferences([partial], this.metadata));
    return super.update(this.criteria(criteria), partial);
  }

  override delete(criteria: unknown): Promise<DeleteResult> {
    return super.delete(this.criteria(criteria));
  }

  override async insert(entity: QueryDeepPartialEntity<T> | QueryDeepPartialEntity<T>[]): Promise<InsertResult> {
    await this.prepare(Array.isArray(entity) ? entity : [entity]);
    return super.insert(entity);
  }

  override async upsert(
    entity: QueryDeepPartialEntity<T> | QueryDeepPartialEntity<T>[],
    conflictPathsOrOptions: string[] | { conflictPaths: string[] },
  ): Promise<InsertResult> {
    await this.prepare(Array.isArray(entity) ? entity : [entity]);
    // The conflict must be within the tenant, or an upsert would take over another tenant's row.
    const conflictPaths = Array.isArray(conflictPathsOrOptions)
      ? conflictPathsOrOptions
      : conflictPathsOrOptions.conflictPaths;
    const scopedPaths = conflictPaths.includes("tenantId") ? conflictPaths : ["tenantId", ...conflictPaths];
    return super.upsert(
      entity,
      Array.isArray(conflictPathsOrOptions) ? scopedPaths : { ...conflictPathsOrOptions, conflictPaths: scopedPaths },
    );
  }

  // One signature for every overload of Repository.save: they differ only in types.
  override async save(entityOrEntities: DeepPartial<T> | DeepPartial<T>[], options?: SaveOptions): Promise<any> {
    const entities = Array.isArray(entityOrEntities) ? entityOrEntities : [entityOrEntities];
    await this.checkOwnership(entities);
    await this.prepare(entities);
    return super.save(entityOrEntities as DeepPartial<T>[], options);
  }

  /** Remove and soft delete take whole entities and match by id alone; use `delete(criteria)`. */
  override remove(): never {
    throw new Error("TenantRepository.remove is not scoped: use delete(criteria)");
  }

  override softRemove(): never {
    throw new Error("TenantRepository.softRemove is not scoped");
  }

  override softDelete(): never {
    throw new Error("TenantRepository.softDelete is not scoped");
  }

  override restore(): never {
    throw new Error("TenantRepository.restore is not scoped");
  }

  override clear(): never {
    throw new Error("TenantRepository.clear would empty every tenant's table");
  }

  private scope(where?: Where<T>): Where<T> {
    const tenant = { tenantId: this.tenantId } as unknown as FindOptionsWhere<T>;
    if (!where) return tenant;
    return Array.isArray(where) ? where.map((item) => ({ ...item, ...tenant })) : { ...where, ...tenant };
  }

  private scopeOptions<O extends FindManyOptions<T> | FindOneOptions<T>>(options?: O): O {
    return { ...options, where: this.scope(options?.where) } as O;
  }

  /** update/delete criteria, where a bare id (or ids) means the primary key. */
  private criteria(criteria: unknown): Where<T> {
    const primary = this.metadata.primaryColumns[0].propertyName;
    if (isId(criteria)) return this.scope({ [primary]: criteria } as FindOptionsWhere<T>);
    if (Array.isArray(criteria) && criteria.every(isId)) {
      return this.scope({ [primary]: In(criteria) } as FindOptionsWhere<T>);
    }
    return this.scope(criteria as Where<T>);
  }

  /** A save of rows that already exist in another tenant would update them there. */
  private async checkOwnership(entities: DeepPartial<T>[]): Promise<void> {
    const primary = this.metadata.primaryColumns[0].propertyName;
    const ids = entities.map((entity) => (entity as ObjectLiteral)[primary] as unknown).filter((id) => id != null);
    if (!ids.length) return;
    const foreign = await new Repository(this.target, this.manager, this.queryRunner).countBy({
      [primary]: In(ids),
      tenantId: Not(this.tenantId),
    } as unknown as FindOptionsWhere<T>);
    if (foreign) throw new NotFoundException(`${entityLabel(this.metadata)} not found`);
  }

  /** Stamps the tenant on the rows and their cascaded children, and checks what they point at is in it. */
  private async prepare(entities: ObjectLiteral[]): Promise<void> {
    const references: References = new Map();
    this.stamp(entities, this.metadata, references);
    await this.checkReferences(references);
  }

  private stamp(entities: ObjectLiteral[], metadata: EntityMetadata, references: References): void {
    for (const entity of entities) {
      if (isTenantOwned(metadata.target)) entity.tenantId = this.tenantId;
      this.collectReferences([entity], metadata, references);
      for (const relation of metadata.relations) {
        if (!relation.isCascadeInsert && !relation.isCascadeUpdate) continue;
        const children = entity[relation.propertyName] as ObjectLiteral | ObjectLiteral[] | null | undefined;
        if (!children) continue;
        this.stamp([children].flat(), relation.inverseEntityMetadata, references);
      }
    }
  }

  /** The ids `entities` point at through many-to-one/one-to-one foreign keys to tenant-owned tables. */
  private collectReferences(
    entities: ObjectLiteral[],
    metadata: EntityMetadata,
    references: References = new Map(),
  ): References {
    for (const relation of metadata.relations) {
      const target = relation.inverseEntityMetadata;
      if (!relation.isOwning || !isTenantOwned(target.target)) continue;
      for (const joinColumn of relation.joinColumns) {
        for (const entity of entities) {
          const value = (entity[joinColumn.propertyName] ?? entity[relation.propertyName]) as unknown;
          const id: unknown =
            value && typeof value === "object"
              ? (value as Record<string, unknown>)[joinColumn.referencedColumn!.propertyName]
              : value;
          if (id == null) continue;
          if (!references.has(target)) references.set(target, new Set());
          references.get(target)!.add(id);
        }
      }
    }
    return references;
  }

  private async checkReferences(references: References): Promise<void> {
    for (const [target, ids] of references) {
      const primary = target.primaryColumns[0].propertyName;
      const found = await this.manager.getRepository(target.target).countBy({
        [primary]: In([...ids]),
        tenantId: this.tenantId,
      });
      if (found < ids.size) throw new NotFoundException(`${entityLabel(target)} not found`);
    }
  }
}
