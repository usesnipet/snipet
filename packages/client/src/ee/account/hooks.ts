import { useMutation } from "@tanstack/react-query";

import { accountService } from "./service";

import type {
  ChangeEmail,
  ForgotPassword,
  LinkToken,
  ResendVerification,
  ResetPassword,
  Signup,
} from "@snipet/shared/ee";
import type { ServicePostOptions } from "../../http";
import type { UseMutationResult } from "@tanstack/react-query";

export const useSignup = (opts?: ServicePostOptions<Signup, void>): UseMutationResult<void, Error, Signup> =>
  useMutation({
    mutationFn: (data) => accountService.signup(data, opts),
    meta: { errorMessage: "Failed to create the account" },
  });

export const useVerifyEmail = (opts?: ServicePostOptions<LinkToken, void>): UseMutationResult<void, Error, LinkToken> =>
  useMutation({ mutationFn: (data) => accountService.verifyEmail(data, opts) });

export const useResendVerification = (
  opts?: ServicePostOptions<ResendVerification, void>,
): UseMutationResult<void, Error, ResendVerification> =>
  useMutation({
    mutationFn: (data) => accountService.resendVerification(data, opts),
    meta: { successMessage: "If the account needs it, a new link is on its way" },
  });

export const useForgotPassword = (
  opts?: ServicePostOptions<ForgotPassword, void>,
): UseMutationResult<void, Error, ForgotPassword> =>
  useMutation({ mutationFn: (data) => accountService.forgotPassword(data, opts) });

export const useResetPassword = (
  opts?: ServicePostOptions<ResetPassword, void>,
): UseMutationResult<void, Error, ResetPassword> =>
  useMutation({
    mutationFn: (data) => accountService.resetPassword(data, opts),
    meta: { errorMessage: "This link doesn't work anymore. Ask for a new one." },
  });

export const useChangeEmail = (
  opts?: ServicePostOptions<ChangeEmail, void>,
): UseMutationResult<void, Error, ChangeEmail> =>
  useMutation({
    mutationFn: (data) => accountService.changeEmail(data, opts),
    meta: {
      successMessage: "Check the new address for a confirmation link",
      errorMessage: "Failed to change the email",
    },
  });
