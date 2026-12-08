import { z } from "zod";

import { createUserSchema } from "../api/user.js";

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

/** POST /auth/forgot-password: the username or the email of the account to reset. */
export const forgotPasswordSchema = resendVerificationSchema;
export type ForgotPassword = z.infer<typeof forgotPasswordSchema>;

/** POST /auth/reset-password: the emailed link's token and the new password. */
export const resetPasswordSchema = linkTokenSchema.extend({ password: z.string().min(8).max(255) });
export type ResetPassword = z.infer<typeof resetPasswordSchema>;

/** POST /auth/me/email: the new address gets a link, and the change applies once it's opened. */
export const changeEmailSchema = z.object({ email: z.email().max(255), currentPassword: z.string().min(1) });
export type ChangeEmail = z.infer<typeof changeEmailSchema>;
