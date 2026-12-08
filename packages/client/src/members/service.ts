import http from "../http";

import {
  createTenantMemberSchema,
  findTenantMembersParamsSchema,
  paginatedTenantMemberSchema,
  tenantMemberSchema,
  updateTenantMemberSchema,
} from "@snipet/shared";

import type {
  CreateTenantMember,
  FindTenantMembersParams,
  Paginated,
  TenantMember,
  UpdateTenantMember,
} from "@snipet/shared";
import type { ServiceDeleteOptions, ServiceGetOptions, ServicePostOptions, ServicePutOptions } from "../http";

const MEMBERS_URL = "/api/members";

const list = async (
  opts: ServiceGetOptions<Paginated<TenantMember>, FindTenantMembersParams> = {},
): Promise<Paginated<TenantMember>> =>
  http.get({
    url: MEMBERS_URL,
    schemas: {
      response: paginatedTenantMemberSchema,
      searchParams: findTenantMembersParamsSchema,
    },
    ...opts,
  });

const findById = async (id: string, opts: ServiceGetOptions<TenantMember> = {}): Promise<TenantMember> =>
  http.get({
    url: `${MEMBERS_URL}/{id}`,
    params: { id },
    schemas: { response: tenantMemberSchema },
    ...opts,
  });

const create = async (
  body: CreateTenantMember,
  opts: ServicePostOptions<CreateTenantMember, TenantMember> = {},
): Promise<TenantMember> =>
  http.post({
    url: MEMBERS_URL,
    body,
    schemas: { body: createTenantMemberSchema, response: tenantMemberSchema },
    ...opts,
  });

const update = async (
  id: string,
  body: UpdateTenantMember,
  opts: ServicePutOptions<UpdateTenantMember, void> = {},
): Promise<void> =>
  http.put({
    url: `${MEMBERS_URL}/{id}`,
    params: { id },
    body,
    schemas: { body: updateTenantMemberSchema },
    ...opts,
  });

const remove = async (id: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({
    url: `${MEMBERS_URL}/{id}`,
    params: { id },
    ...opts,
  });

/** The root only: the member, an admin, becomes the root and the caller an admin. */
const transferRoot = async (id: string, opts: ServicePostOptions<void, void> = {}): Promise<void> =>
  http.post({
    url: `${MEMBERS_URL}/{id}/transfer-root`,
    params: { id },
    ...opts,
  });

/** The members of the signed-in user's tenant, each with their user. */
export const membersService = { list, findById, create, update, delete: remove, transferRoot };
