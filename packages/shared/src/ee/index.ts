import { z } from "zod";

import { createUserSchema } from "../api/user.js";
import { roleSchema } from "../api/tenant.js";

/** POST /auth/signup. With an invite's token, the email is taken as verified and the user joins its tenant. */
export const signupSchema = createUserSchema.extend({
  email: z.email().max(255),
  inviteToken: z.string().optional(),
});
export type Signup = z.infer<typeof signupSchema>;

/** POST /auth/verify-email and POST /tenants/invites/accept: the token from the emailed link. */
export const linkTokenSchema = z.object({ token: z.string().min(1) });
export type LinkToken = z.infer<typeof linkTokenSchema>;

/** POST /auth/resend-verification: the username or the email. */
export const resendVerificationSchema = z.object({ login: z.string().min(1) });
export type ResendVerification = z.infer<typeof resendVerificationSchema>;

export const createTenantSchema = z.object({ name: z.string().trim().min(1).max(255) });
export type CreateTenant = z.infer<typeof createTenantSchema>;

export const inviteMemberSchema = z.object({ email: z.email().max(255), role: roleSchema });
export type InviteMember = z.infer<typeof inviteMemberSchema>;

/** What an invite token carries; readable without the key, so the page can show it before accepting. */
export interface InvitePayload {
  tid: string;
  tenantName: string;
  email: string;
  role: z.infer<typeof roleSchema>;
}
