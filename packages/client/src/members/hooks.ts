import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { membersService } from "./service";

import type {
  CreateTenantMember,
  FindTenantMembersParams,
  Paginated,
  TenantMember,
  UpdateTenantMember,
} from "@snipet/shared";
import type { ServiceDeleteOptions, ServiceGetOptions, ServicePostOptions, ServicePutOptions } from "../http";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

const BASE_QUERY_KEY = "members";

export const listMembersQueryKey = () => [BASE_QUERY_KEY] as const;
export const useListMembers = (
  opts?: ServiceGetOptions<Paginated<TenantMember>, FindTenantMembersParams>,
): UseQueryResult<Paginated<TenantMember>, Error> =>
  useQuery({
    queryKey: [...listMembersQueryKey(), opts?.searchParams],
    queryFn: () => membersService.list(opts),
  });

export const memberQueryKey = (id: string) => [BASE_QUERY_KEY, id] as const;
export const useMember = (id: string, opts?: ServiceGetOptions<TenantMember>): UseQueryResult<TenantMember, Error> =>
  useQuery({
    queryKey: memberQueryKey(id),
    queryFn: () => membersService.findById(id, opts),
    enabled: !!id,
  });

export const useCreateMember = (
  opts?: ServicePostOptions<CreateTenantMember, TenantMember>,
): UseMutationResult<TenantMember, Error, { data: CreateTenantMember }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ data }) => membersService.create(data, opts),
    meta: { successMessage: "User created", errorMessage: "Failed to create user" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listMembersQueryKey() }),
  });
};

export const useUpdateMember = (
  opts?: ServicePutOptions<UpdateTenantMember, void>,
): UseMutationResult<void, Error, { id: string; data: UpdateTenantMember }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ data, id }) => membersService.update(id, data, opts),
    meta: { successMessage: "User updated", errorMessage: "Failed to update user" },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: listMembersQueryKey() });
      queryClient.invalidateQueries({ queryKey: memberQueryKey(id) });
    },
  });
};

export const useDeleteMember = (opts?: ServiceDeleteOptions<void>): UseMutationResult<void, Error, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => membersService.delete(id, opts),
    meta: { successMessage: "User deleted", errorMessage: "Failed to delete user" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listMembersQueryKey() }),
  });
};

export const useTransferRoot = (opts?: ServicePostOptions<void, void>): UseMutationResult<void, Error, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => membersService.transferRoot(id, opts),
    meta: { successMessage: "Workspace transferred", errorMessage: "Failed to transfer the workspace" },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listMembersQueryKey() }),
  });
};
