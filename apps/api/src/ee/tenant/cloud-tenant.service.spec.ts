import { QuotaPolicy } from "#src/modules/quota/quota.policy.js";
import { QuotaService } from "#src/modules/quota/quota.service.js";
import { AppContext } from "#src/common/context/app-context.js";
import { AgentEntity } from "#src/modules/agent/agent.entity.js";
import { KnowledgeBaseEntity } from "#src/modules/knowledge/base/knowledge-base.entity.js";
import { TenantEntity } from "#src/modules/tenant/tenant.entity.js";
import { jest } from "@jest/globals";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Role } from "@snipet/shared";

import { CloudTenantService } from "./cloud-tenant.service.js";

import type { AuthUser } from "#src/common/guards/strategies/auth-strategy.js";
import type { FilesStorage } from "#src/modules/files/files.storage.js";
import type { KnowledgeBaseService } from "#src/modules/knowledge/base/knowledge-base.service.js";
import type { TenantMemberService } from "#src/modules/tenant/tenant-member.service.js";
import type { EntityManager } from "typeorm";

const user = { id: "u1", tenantId: "t1", role: Role.Admin, name: "Ana" } as AuthUser;
const ctx = AppContext.create("test").withAuth({ type: "user", user });

/** The caller is `role` in tenant t1, and in no other tenant. */
function setup(role: Role) {
  const repoMock = (rows: unknown[]) => ({
    find: jest.fn(() => Promise.resolve(rows)),
    findOneByOrFail: jest.fn(() => Promise.resolve({ id: "t1", name: "Acme", avatar: "tenants/old.webp" })),
    update: jest.fn(() => Promise.resolve()),
    delete: jest.fn(() => Promise.resolve()),
  });
  const repos = new Map<unknown, ReturnType<typeof repoMock>>([
    [TenantEntity, repoMock([])],
    [KnowledgeBaseEntity, repoMock([{ id: "kb1" }])],
    [AgentEntity, repoMock([{ id: "a1", avatar: "agents/a1.webp" }])],
  ]);
  const manager = { getRepository: (target: unknown) => repos.get(target) };
  const members = { findByUser: jest.fn(() => Promise.resolve([{ tenantId: "t1", role }])) };
  const storage = {
    putDataUrl: jest.fn(() => Promise.resolve("tenants/new.webp")),
    delete: jest.fn(() => Promise.resolve()),
  };
  const knowledgeBases = { deleteById: jest.fn(() => Promise.resolve()) };
  const service = new CloudTenantService(
    manager as unknown as EntityManager,
    {} as never,
    members as unknown as TenantMemberService,
    {} as never,
    {} as never,
    {} as never,
    storage as unknown as FilesStorage,
    knowledgeBases as unknown as KnowledgeBaseService,
    new QuotaService({} as never, new QuotaPolicy()),
    {} as never,
  );
  return { service, tenants: repos.get(TenantEntity)!, storage, knowledgeBases };
}

describe("CloudTenantService", () => {
  it("refuses to rename below admin, and to delete below root", async () => {
    const { service, tenants } = setup(Role.Maintainer);
    await expect(service.update(ctx, "t1", { name: "New" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tenants.update).not.toHaveBeenCalled();

    const { service: adminService, tenants: adminTenants } = setup(Role.Admin);
    await adminService.update(ctx, "t1", { name: "New" });
    await expect(adminService.remove(ctx, "t1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(adminTenants.delete).not.toHaveBeenCalled();
  });

  it("doesn't find a tenant the caller isn't in", async () => {
    const { service } = setup(Role.Admin);
    await expect(service.remove(ctx, "t2")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("uploads a new picture and deletes the previous file", async () => {
    const { service, tenants, storage } = setup(Role.Admin);
    await service.update(ctx, "t1", { name: "Acme", avatar: "data:image/webp;base64,AAAA" });
    expect(tenants.update).toHaveBeenCalledWith("t1", { name: "Acme", avatar: "tenants/new.webp" });
    expect(storage.delete).toHaveBeenCalledWith("tenants/old.webp");
  });

  it("deletes the knowledge bases before the tenant, then the pictures", async () => {
    const { service, tenants, storage, knowledgeBases } = setup(Role.Root);
    await service.remove(ctx, "t1");
    expect(knowledgeBases.deleteById).toHaveBeenCalledWith(expect.anything(), "kb1");
    expect(knowledgeBases.deleteById.mock.invocationCallOrder[0]).toBeLessThan(
      tenants.delete.mock.invocationCallOrder[0],
    );
    expect(storage.delete).toHaveBeenCalledWith("tenants/old.webp");
    expect(storage.delete).toHaveBeenCalledWith("agents/a1.webp");
  });
});
