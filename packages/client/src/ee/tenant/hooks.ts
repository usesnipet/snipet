import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { tenantService } from "./service";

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
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

const BASE_QUERY_KEY = "tenants";

export const myTenantsQueryKey = () => [BASE_QUERY_KEY, "mine"] as const;
export const useMyTenants = (opts?: ServiceGetOptions<TenantMember[]>): UseQueryResult<TenantMember[], Error> =>
  useQuery({
    queryKey: myTenantsQueryKey(),
    queryFn: () => tenantService.mine(opts),
  });

export const useCreateTenant = (
  opts?: ServicePostOptions<CreateTenant, AuthResponse>,
): UseMutationResult<AuthResponse, Error, CreateTenant> =>
  useMutation({
    mutationFn: (data) => tenantService.create(data, opts),
    meta: { errorMessage: "Failed to create the workspace" },
  });

export const useUpdateTenant = (
  opts?: ServicePutOptions<UpdateTenant, Tenant>,
): UseMutationResult<Tenant, Error, { id: string; data: UpdateTenant }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => tenantService.update(id, data, opts),
    meta: { successMessage: "Workspace saved", errorMessage: "Couldn't save the workspace" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: myTenantsQueryKey() }),
  });
};

/** Leaves the cache alone: what follows (a new session, or another page) decides what to refetch. */
export const useDeleteTenant = (opts?: ServiceDeleteOptions<void>): UseMutationResult<void, Error, string> =>
  useMutation({
    mutationFn: (id) => tenantService.remove(id, opts),
    meta: { successMessage: "Workspace deleted", errorMessage: "Couldn't delete the workspace" },
  });

export const useSwitchTenant = (
  opts?: ServicePostOptions<void, AuthResponse>,
): UseMutationResult<AuthResponse, Error, string> =>
  useMutation({
    mutationFn: (tenantId) => tenantService.switchTo(tenantId, opts),
    meta: { errorMessage: "Couldn't switch workspace" },
  });

export const useLeaveTenant = (opts?: ServiceDeleteOptions<void>): UseMutationResult<void, Error, string> =>
  useMutation({
    mutationFn: (tenantId) => tenantService.leave(tenantId, opts),
    meta: { errorMessage: "Couldn't leave the workspace" },
  });

export const invitesQueryKey = () => [BASE_QUERY_KEY, "invites"] as const;
export const useListInvites = (opts?: ServiceGetOptions<TenantInvite[]>): UseQueryResult<TenantInvite[], Error> =>
  useQuery({
    queryKey: invitesQueryKey(),
    queryFn: () => tenantService.listInvites(opts),
  });

export const useInviteMember = (
  opts?: ServicePostOptions<InviteMember, void>,
): UseMutationResult<void, Error, InviteMember> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data) => tenantService.invite(data, opts),
    meta: { successMessage: "Invite sent", errorMessage: "Failed to send the invite" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitesQueryKey() }),
  });
};

export const useRevokeInvite = (opts?: ServiceDeleteOptions<void>): UseMutationResult<void, Error, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => tenantService.revokeInvite(id, opts),
    meta: { successMessage: "Invite revoked", errorMessage: "Failed to revoke the invite" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitesQueryKey() }),
  });
};

export const useAcceptInvite = (
  opts?: ServicePostOptions<LinkToken, AuthResponse>,
): UseMutationResult<AuthResponse, Error, LinkToken> =>
  useMutation({
    mutationFn: (data) => tenantService.acceptInvite(data, opts),
    meta: { errorMessage: "Couldn't accept the invite" },
  });

export const receivedInvitesQueryKey = () => [BASE_QUERY_KEY, "invites", "received"] as const;
export const useReceivedInvites = (
  opts?: ServiceGetOptions<ReceivedInvite[]>,
): UseQueryResult<ReceivedInvite[], Error> =>
  useQuery({
    queryKey: receivedInvitesQueryKey(),
    queryFn: () => tenantService.listReceivedInvites(opts),
  });

/** Leaves the cache alone: the session returned is in another tenant, and entering it clears the cache. */
export const useAcceptReceivedInvite = (
  opts?: ServicePostOptions<void, AuthResponse>,
): UseMutationResult<AuthResponse, Error, string> =>
  useMutation({
    mutationFn: (id) => tenantService.acceptReceivedInvite(id, opts),
    meta: { errorMessage: "Couldn't join the workspace" },
  });

export const useDeclineReceivedInvite = (opts?: ServiceDeleteOptions<void>): UseMutationResult<void, Error, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => tenantService.declineReceivedInvite(id, opts),
    meta: { successMessage: "Invite declined", errorMessage: "Couldn't decline the invite" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: receivedInvitesQueryKey() }),
  });
};
