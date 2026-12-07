import { Public } from "#src/common/decorators/auth.decorator.js";
import { RateLimit } from "#src/common/rate-limit/rate-limit.js";
import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { Ctx, ZodPipe } from "@snipet/server-common";
import { linkTokenSchema, resendVerificationSchema, signupSchema } from "@snipet/shared/ee";

import { AccountService } from "./account.service.js";

import type { AppContext } from "#src/common/context/app-context.js";
import type { LinkToken, ResendVerification, Signup } from "@snipet/shared/ee";

/** Public account routes: signup and email verification. */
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
}
