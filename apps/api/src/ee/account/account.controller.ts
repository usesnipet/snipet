import { AccountAuth, Private, Public } from "#src/common/decorators/auth.decorator.js";
import { RateLimit } from "#src/common/rate-limit/rate-limit.js";
import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { Ctx, ZodPipe } from "@snipet/server-common";
import {
  changeEmailSchema,
  forgotPasswordSchema,
  linkTokenSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signupSchema,
} from "@snipet/shared/ee";

import { AccountService } from "./account.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type {
  ChangeEmail,
  ForgotPassword,
  LinkToken,
  ResendVerification,
  ResetPassword,
  Signup,
} from "@snipet/shared/ee";

/** Account routes: signup, email verification and change, password reset. All public but the email change. */
@Public()
@Controller("auth")
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  @Post("signup")
  @HttpCode(204)
  @RateLimit("account-email")
  signup(@Ctx() ctx: AppContext, @Body(new ZodPipe(signupSchema)) dto: Signup) {
    return this.accountService.signup(ctx, dto);
  }

  @Post("verify-email")
  @HttpCode(204)
  verifyEmail(@Ctx() ctx: AppContext, @Body(new ZodPipe(linkTokenSchema)) dto: LinkToken) {
    return this.accountService.verifyEmail(ctx, dto.token);
  }

  @Post("resend-verification")
  @HttpCode(204)
  @RateLimit("account-email")
  resendVerification(@Ctx() ctx: AppContext, @Body(new ZodPipe(resendVerificationSchema)) dto: ResendVerification) {
    return this.accountService.resendVerification(ctx, dto.login);
  }

  @Post("forgot-password")
  @HttpCode(204)
  @RateLimit("account-email")
  forgotPassword(@Ctx() ctx: AppContext, @Body(new ZodPipe(forgotPasswordSchema)) dto: ForgotPassword) {
    return this.accountService.forgotPassword(ctx, dto.login);
  }

  @Post("reset-password")
  @HttpCode(204)
  resetPassword(@Ctx() ctx: AppContext, @Body(new ZodPipe(resetPasswordSchema)) dto: ResetPassword) {
    return this.accountService.resetPassword(ctx, dto);
  }

  @Private(AccountAuth())
  @Post("me/email")
  @HttpCode(204)
  @RateLimit("account-email")
  changeEmail(@Ctx() ctx: AppContext, @Body(new ZodPipe(changeEmailSchema)) dto: ChangeEmail) {
    return this.accountService.changeEmail(ctx, dto);
  }
}
