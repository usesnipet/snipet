import { z } from "zod";

import { tenantMemberSchema } from "./tenant.js";
import { userSchema } from "./user.js";

export const loginSchema = z.object({
  /** The username or the email. */
  username: z.string().min(1),
  password: z.string().min(1),
});
export type Login = z.infer<typeof loginSchema>;

/** Body of both POST /auth/refresh and POST /auth/logout. */
export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshToken = z.infer<typeof refreshTokenSchema>;

export const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(255),
});
export type ChangeOwnPassword = z.infer<typeof changeOwnPasswordSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  expiresAt: z.coerce.date(),
  refreshToken: z.string(),
  refreshExpiresAt: z.coerce.date(),
  user: userSchema,
  /** The tenant the session is in, with the user's role there; includes `tenant`. Null before the user joins one. */
  member: tenantMemberSchema.nullable(),
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

/** GET /auth/me: who is signed in, and in which tenant. */
export const meSchema = authResponseSchema.pick({ user: true, member: true });
export type Me = z.infer<typeof meSchema>;
