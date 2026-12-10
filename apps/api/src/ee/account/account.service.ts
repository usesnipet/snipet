import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { MailService } from "#src/infra/mail/mail.service.js";
import { AuthService } from "#src/modules/auth/auth.service.js";
import { UserEntity } from "#src/modules/user/user.entity.js";
import { UserService } from "#src/modules/user/user.service.js";
import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { compare } from "bcryptjs";
import { createHash } from "node:crypto";
import { EntityManager } from "typeorm";

import { LinkTokens } from "../link-token/link-tokens.js";
import { CloudTenantService } from "../tenant/cloud-tenant.service.js";

import type { ChangeEmail, InvitePayload, ResetPassword, Signup } from "@snipet/shared/ee";

/**
 * What a verification link carries. `email` is the address it was sent to. An
 * email change also carries `from`, the address it replaces: the link only
 * applies while the account still has it, so an old link can't undo a later change.
 */
interface VerifyEmailPayload {
  sub: string;
  email: string;
  from?: string | null;
}

/** What a password reset link carries: a fingerprint of the hash it replaces, so the link dies once the password changes. */
interface ResetPasswordPayload {
  sub: string;
  pwd: string;
}

const VERIFY_EMAIL_TTL_SECONDS = 24 * 60 * 60;
const RESET_PASSWORD_TTL_SECONDS = 60 * 60;

const fingerprintOf = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);

/**
 * Signup, email verification and change, and password reset by email. Signing
 * in is the core AuthService's, which refuses unverified emails here.
 */
@Injectable()
export class AccountService extends BaseService<AppContext> {
  constructor(
    manager: EntityManager,
    private readonly userService: UserService,
    private readonly authService: AuthService,
    private readonly cloudTenantService: CloudTenantService,
    private readonly linkTokens: LinkTokens,
    private readonly mailService: MailService,
  ) {
    super(manager);
  }

  /**
   * Creates the account. With an invite for the same email, the invite proves
   * the address: it's verified at once and the user joins the invite's tenant.
   * Otherwise a verification link is emailed.
   */
  async signup(ctx: AppContext, { inviteToken, ...dto }: Signup): Promise<void> {
    const email = dto.email.toLowerCase();
    const invite = inviteToken ? await this.linkTokens.verify<InvitePayload>("invite", inviteToken) : null;
    if (invite && invite.email !== email) throw new BadRequestException("the invite is for another email");

    const user = await this.transaction(ctx, async (ctx) => {
      const user = await this.userService.create(ctx, { ...dto, email, emailVerifiedAt: invite ? new Date() : null });
      if (invite) await this.cloudTenantService.useInvite(ctx.withTenant(invite.tid), invite.iid, user.id);
      return user;
    });
    if (!invite) await this.sendVerification(user, email);
  }

  /** Marks the email verified, or applies the email change the link confirms. */
  async verifyEmail(ctx: AppContext, token: string): Promise<void> {
    const { sub, email, from } = await this.linkTokens.verify<VerifyEmailPayload>("verify-email", token);
    const user = await this.repositoryOf(ctx, UserEntity).findOneBy({ id: sub });
    const current = user?.email?.toLowerCase() ?? null;
    if (!user) throw new BadRequestException("invalid or expired link");

    if (from !== undefined) {
      if (current !== from) throw new BadRequestException("invalid or expired link");
      await this.userService.updateById(ctx, user.id, { email, emailVerifiedAt: new Date() });
      return;
    }
    if (current !== email) throw new BadRequestException("invalid or expired link");
    if (!user.emailVerifiedAt) await this.userService.updateById(ctx, user.id, { emailVerifiedAt: new Date() });
  }

  /** Emails a new link when `login` names an account with an unverified email; says nothing either way. */
  async resendVerification(ctx: AppContext, login: string): Promise<void> {
    const user = await this.userService.findByLoginWithPassword(ctx, login);
    if (user?.email && !user.emailVerifiedAt) await this.sendVerification(user, user.email.toLowerCase());
  }

  /**
   * Sends the address a link to confirm it as the caller's new email. Nothing
   * changes until it's opened; until then, the old address still signs in.
   */
  async changeEmail(ctx: AppContext, { email, currentPassword }: ChangeEmail): Promise<void> {
    const user = await this.userService.findByIdWithPassword(ctx, ctx.user.id);
    if (!user || !(await compare(currentPassword, user.password))) {
      throw new UnauthorizedException("current password is incorrect");
    }
    const newEmail = email.toLowerCase();
    const taken = await this.userService.findByLoginWithPassword(ctx, newEmail);
    if (taken && taken.id !== user.id) throw new ConflictException("already exists");
    await this.sendVerification(user, newEmail, user.email?.toLowerCase() ?? null);
  }

  /** Emails a reset link when `login` names an account with an email; says nothing either way. */
  async forgotPassword(ctx: AppContext, login: string): Promise<void> {
    const user = await this.userService.findByLoginWithPassword(ctx, login);
    if (!user?.email) return;
    const payload: ResetPasswordPayload = { sub: user.id, pwd: fingerprintOf(user.password) };
    const token = await this.linkTokens.sign("reset-password", payload, RESET_PASSWORD_TTL_SECONDS);
    const link = `${env.WEB_URL}/reset-password?token=${encodeURIComponent(token)}`;
    await this.mailService.send({
      to: user.email,
      subject: "Reset your Snipet password",
      text: `Hi ${user.name},\n\nOpen this link to choose a new password:\n${link}\n\nIt expires in 1 hour. If you didn't ask for it, ignore this email.`,
    });
  }

  /**
   * Sets the new password and signs out every session. The link proves the
   * email, so an unverified one becomes verified.
   */
  async resetPassword(ctx: AppContext, { token, password }: ResetPassword): Promise<void> {
    const { sub, pwd } = await this.linkTokens.verify<ResetPasswordPayload>("reset-password", token);
    const user = await this.userService.findByIdWithPassword(ctx, sub);
    if (!user || fingerprintOf(user.password) !== pwd) throw new BadRequestException("invalid or expired link");

    await this.userService.updateById(ctx, user.id, { password, emailVerifiedAt: user.emailVerifiedAt ?? new Date() });
    await this.authService.revokeSessions(ctx, user.id);
  }

  /** Emails `user` a link confirming `email`: theirs to verify, or with `from`, the one replacing it. */
  private async sendVerification(user: UserEntity, email: string, from?: string | null): Promise<void> {
    const payload: VerifyEmailPayload = { sub: user.id, email, ...(from !== undefined && { from }) };
    const token = await this.linkTokens.sign("verify-email", payload, VERIFY_EMAIL_TTL_SECONDS);
    const link = `${env.WEB_URL}/verify-email?token=${encodeURIComponent(token)}`;
    const reason =
      from === undefined ? "verify your email and activate your account" : "confirm this as your new email";
    await this.mailService.send({
      to: email,
      subject: from === undefined ? "Verify your Snipet email" : "Confirm your new Snipet email",
      text: `Hi ${user.name},\n\nOpen this link to ${reason}:\n${link}\n\nIt expires in 24 hours.`,
    });
  }
}
