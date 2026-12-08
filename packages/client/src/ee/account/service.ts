import http from "../../http";
import {
  changeEmailSchema,
  forgotPasswordSchema,
  linkTokenSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signupSchema,
} from "@snipet/shared/ee";

import type {
  ChangeEmail,
  ForgotPassword,
  LinkToken,
  ResendVerification,
  ResetPassword,
  Signup,
} from "@snipet/shared/ee";
import type { ServicePostOptions } from "../../http";

const AUTH_URL = "/api/auth";

const signup = async (body: Signup, opts: ServicePostOptions<Signup, void> = {}): Promise<void> =>
  http.post({ url: `${AUTH_URL}/signup`, body, schemas: { body: signupSchema }, ...opts });

/** Opens the emailed link: verifies the email, or applies an email change. */
const verifyEmail = async (body: LinkToken, opts: ServicePostOptions<LinkToken, void> = {}): Promise<void> =>
  http.post({ url: `${AUTH_URL}/verify-email`, body, schemas: { body: linkTokenSchema }, ...opts });

const resendVerification = async (
  body: ResendVerification,
  opts: ServicePostOptions<ResendVerification, void> = {},
): Promise<void> =>
  http.post({ url: `${AUTH_URL}/resend-verification`, body, schemas: { body: resendVerificationSchema }, ...opts });

const forgotPassword = async (
  body: ForgotPassword,
  opts: ServicePostOptions<ForgotPassword, void> = {},
): Promise<void> =>
  http.post({ url: `${AUTH_URL}/forgot-password`, body, schemas: { body: forgotPasswordSchema }, ...opts });

const resetPassword = async (body: ResetPassword, opts: ServicePostOptions<ResetPassword, void> = {}): Promise<void> =>
  http.post({ url: `${AUTH_URL}/reset-password`, body, schemas: { body: resetPasswordSchema }, ...opts });

/** Emails a link to the new address; the change applies once it's opened. */
const changeEmail = async (body: ChangeEmail, opts: ServicePostOptions<ChangeEmail, void> = {}): Promise<void> =>
  http.post({ url: `${AUTH_URL}/me/email`, body, schemas: { body: changeEmailSchema }, ...opts });

/** Enterprise account routes: signup, email verification and change, password reset. */
export const accountService = { signup, verifyEmail, resendVerification, forgotPassword, resetPassword, changeEmail };
