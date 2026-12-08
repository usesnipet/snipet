import http from "../../http";
import { authResponseSchema, tenantMemberSchema, tenantSchema } from "@snipet/shared";
import {
  createTenantSchema,
  inviteMemberSchema,
  linkTokenSchema,
  receivedInviteSchema,
  tenantInviteSchema,
  updateTenantSchema,
} from "@snipet/shared/ee";
import { z } from "zod";

import type { AuthResponse, Tenant, TenantMember } from "@snipet/shared";
import type {
  CreateTenant,
  InviteMember,
  LinkToken,
  ReceivedInvite,
  TenantInvite,
  UpdateTenant,
} from "@snipet/shared/ee";
import type { ServiceDeleteOptions, ServiceGetOptions, ServicePostOptions, ServicePutOptions } from "../../http";

const TENANTS_URL = "/api/tenants";

/** The signed-in user's memberships, with their tenants. */
const mine = async (opts: ServiceGetOptions<TenantMember[]> = {}): Promise<TenantMember[]> =>
  http.get({ url: TENANTS_URL, schemas: { response: z.array(tenantMemberSchema) }, ...opts });

/** Creates a tenant with the user as its admin; the session returned is in it. */
const create = async (body: CreateTenant, opts: ServicePostOptions<CreateTenant, AuthResponse> = {}) =>
  http.post({ url: TENANTS_URL, body, schemas: { body: createTenantSchema, response: authResponseSchema }, ...opts });

/** Renames the tenant and sets its picture; its admins only. */
const update = async (
  id: string,
  body: UpdateTenant,
  opts: ServicePutOptions<UpdateTenant, Tenant> = {},
): Promise<Tenant> =>
  http.put({
    url: `${TENANTS_URL}/{id}`,
    params: { id },
    body,
    schemas: { body: updateTenantSchema, response: tenantSchema },
    ...opts,
  });

/** Deletes the tenant and everything in it; its admins only. */
const remove = async (id: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({ url: `${TENANTS_URL}/{id}`, params: { id }, ...opts });

/** A session in another of the user's tenants. */
const switchTo = async (tenantId: string, opts: ServicePostOptions<void, AuthResponse> = {}): Promise<AuthResponse> =>
  http.post({
    url: `${TENANTS_URL}/{id}/session`,
    params: { id: tenantId },
    schemas: { response: authResponseSchema },
    ...opts,
  });

/** The user leaves the tenant; their account stays. */
const leave = async (tenantId: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({ url: `${TENANTS_URL}/{id}/membership`, params: { id: tenantId }, ...opts });

/** The session's tenant's pending invites. */
const listInvites = async (opts: ServiceGetOptions<TenantInvite[]> = {}): Promise<TenantInvite[]> =>
  http.get({ url: `${TENANTS_URL}/invites`, schemas: { response: z.array(tenantInviteSchema) }, ...opts });

const invite = async (body: InviteMember, opts: ServicePostOptions<InviteMember, void> = {}): Promise<void> =>
  http.post({ url: `${TENANTS_URL}/invites`, body, schemas: { body: inviteMemberSchema }, ...opts });

const revokeInvite = async (id: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({ url: `${TENANTS_URL}/invites/{id}`, params: { id }, ...opts });

/** Joins the invite's tenant; the session returned is in it. */
const acceptInvite = async (
  body: LinkToken,
  opts: ServicePostOptions<LinkToken, AuthResponse> = {},
): Promise<AuthResponse> =>
  http.post({
    url: `${TENANTS_URL}/invites/accept`,
    body,
    schemas: { body: linkTokenSchema, response: authResponseSchema },
    ...opts,
  });

/** Invites sent to the signed-in user's email, from any tenant. */
const listReceivedInvites = async (opts: ServiceGetOptions<ReceivedInvite[]> = {}): Promise<ReceivedInvite[]> =>
  http.get({ url: `${TENANTS_URL}/invites/received`, schemas: { response: z.array(receivedInviteSchema) }, ...opts });

/** Joins the invite's tenant; the session returned is in it. */
const acceptReceivedInvite = async (
  id: string,
  opts: ServicePostOptions<void, AuthResponse> = {},
): Promise<AuthResponse> =>
  http.post({
    url: `${TENANTS_URL}/invites/received/{id}/accept`,
    params: { id },
    schemas: { response: authResponseSchema },
    ...opts,
  });

const declineReceivedInvite = async (id: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({ url: `${TENANTS_URL}/invites/received/{id}`, params: { id }, ...opts });

/** Enterprise tenant routes: the user's tenants and the session tenant's invites. */
export const tenantService = {
  mine,
  create,
  update,
  remove,
  switchTo,
  leave,
  listInvites,
  invite,
  revokeInvite,
  acceptInvite,
  listReceivedInvites,
  acceptReceivedInvite,
  declineReceivedInvite,
};
