import { useMutation, useQuery } from "@tanstack/react-query";
import { authResponseSchema, tenantMemberSchema } from "@snipet/shared";
import {
  createTenantSchema,
  inviteMemberSchema,
  linkTokenSchema,
  resendVerificationSchema,
  signupSchema,
} from "@snipet/shared/ee";
import { z } from "zod";

import http from "../http";

import type { AuthResponse, TenantMember } from "@snipet/shared";
import type { CreateTenant, InviteMember, LinkToken, ResendVerification, Signup } from "@snipet/shared/ee";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

const TENANTS_URL = "/api/tenants";

/** Enterprise account and tenant routes: signup, email verification, tenants and invites. */
export const tenancyService = {
  signup: (body: Signup): Promise<void> =>
    http.post({ url: "/api/auth/signup", body, schemas: { body: signupSchema } }),
  verifyEmail: (body: LinkToken): Promise<void> =>
    http.post({ url: "/api/auth/verify-email", body, schemas: { body: linkTokenSchema } }),
  resendVerification: (body: ResendVerification): Promise<void> =>
    http.post({ url: "/api/auth/resend-verification", body, schemas: { body: resendVerificationSchema } }),
  /** The signed-in user's memberships, with their tenants. */
  mine: (): Promise<TenantMember[]> =>
    http.get({ url: TENANTS_URL, schemas: { response: z.array(tenantMemberSchema) } }),
  create: (body: CreateTenant): Promise<AuthResponse> =>
    http.post({ url: TENANTS_URL, body, schemas: { body: createTenantSchema, response: authResponseSchema } }),
  /** A session in another of the user's tenants. */
  switch: (tenantId: string): Promise<AuthResponse> =>
    http.post({
      url: `${TENANTS_URL}/{id}/session`,
      params: { id: tenantId },
      schemas: { response: authResponseSchema },
    }),
  invite: (body: InviteMember): Promise<void> =>
    http.post({ url: `${TENANTS_URL}/invites`, body, schemas: { body: inviteMemberSchema } }),
  acceptInvite: (body: LinkToken): Promise<AuthResponse> =>
    http.post({
      url: `${TENANTS_URL}/invites/accept`,
      body,
      schemas: { body: linkTokenSchema, response: authResponseSchema },
    }),
};

export const useMyTenants = (): UseQueryResult<TenantMember[], Error> =>
  useQuery({ queryKey: ["tenants", "mine"], queryFn: tenancyService.mine });

export const useSignup = (): UseMutationResult<void, Error, Signup> =>
  useMutation({ mutationFn: tenancyService.signup });

export const useVerifyEmail = (): UseMutationResult<void, Error, LinkToken> =>
  useMutation({ mutationFn: tenancyService.verifyEmail });

export const useResendVerification = (): UseMutationResult<void, Error, ResendVerification> =>
  useMutation({
    mutationFn: tenancyService.resendVerification,
    meta: { successMessage: "If the account needs it, a new link is on its way" },
  });

export const useInviteMember = (): UseMutationResult<void, Error, InviteMember> =>
  useMutation({
    mutationFn: tenancyService.invite,
    meta: { successMessage: "Invite sent", errorMessage: "Failed to send the invite" },
  });
