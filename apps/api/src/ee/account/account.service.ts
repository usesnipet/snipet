import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { TenantMember } from "#src/modules/tenant/tenant-member.entity.js";
import { User } from "#src/modules/user/user.entity.js";
import { UserService } from "#src/modules/user/user.service.js";
import { BadRequestException, Injectable } from "@nestjs/common";
import { BaseService } from "@snipet/server-common";
import { EntityManager } from "typeorm";

import { LinkTokens } from "../link-tokens.js";
import { MailService } from "../mail/mail.service.js";

import type { InvitePayload, Signup } from "@snipet/shared/ee";

/** What a verification link carries: the email checked, so a later email change voids it. */
interface VerifyEmailPayload {
  sub: string;
  email: string;
}

const VERIFY_EMAIL_TTL_SECONDS = 24 * 60 * 60;

/** Signup and email verification. Signing in is the core AuthService's, which refuses unverified emails here. */
@Injectable()
export class AccountService extends BaseService<AppContext> {
  constructor(
    manager: EntityManager,
    private readonly userService: UserService,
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
      if (invite) {
        await this.repositoryOf(ctx.withTenant(invite.tid), TenantMember).insert({
          userId: user.id,
          role: invite.role,
        });
      }
      return user;
    });
    if (!invite) await this.sendVerification(user);
  }

  /** Marks the email verified, if it's still the one the link was sent to. */
  async verifyEmail(ctx: AppContext, token: string): Promise<void> {
    const { sub, email } = await this.linkTokens.verify<VerifyEmailPayload>("verify-email", token);
    const user = await this.repositoryOf(ctx, User).findOneBy({ id: sub });
    if (user?.email?.toLowerCase() !== email) throw new BadRequestException("invalid or expired link");
    if (!user.emailVerifiedAt) await this.userService.updateById(ctx, user.id, { emailVerifiedAt: new Date() });
  }

  /** Emails a new link when `login` names an account with an unverified email; says nothing either way. */
  async resendVerification(ctx: AppContext, login: string): Promise<void> {
    const user = await this.userService.findByLoginWithPassword(ctx, login);
    if (user?.email && !user.emailVerifiedAt) await this.sendVerification(user);
  }

  private async sendVerification(user: User): Promise<void> {
    const email = user.email!.toLowerCase();
    const token = await this.linkTokens.sign("verify-email", { sub: user.id, email }, VERIFY_EMAIL_TTL_SECONDS);
    const link = `${env.WEB_URL}/verify-email?token=${encodeURIComponent(token)}`;
    await this.mailService.send({
      to: email,
      subject: "Verify your Snipet email",
      text: `Hi ${user.name},\n\nOpen this link to verify your email and activate your account:\n${link}\n\nIt expires in 24 hours.`,
    });
  }
}
