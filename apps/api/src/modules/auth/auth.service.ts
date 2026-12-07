import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { compare } from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { BaseService } from "@snipet/server-common";
import { EntityManager, IsNull, Repository } from "typeorm";

import { User } from "../user/user.entity.js";
import { TenantMemberService } from "../tenant/tenant-member.service.js";
import { UserService } from "../user/user.service.js";

import { RefreshToken } from "./refresh-token.entity.js";

import type { AuthResponse, ChangeOwnPassword, Login, Me } from "@snipet/shared";
import type { AccessTokenPayload } from "#src/common/guards/strategies/user.strategy.js";
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Compared against when the user doesn't exist, so a missing username takes
 * as long as a wrong password.
 */
const DUMMY_HASH = "$2b$10$iAUNUSSZXAaWjiua2JVePebu/Y89bK0ftvKbhFFWk/jjafAjD5.ee";

@Injectable()
export class AuthService extends BaseService<AppContext> {
  constructor(
    protected readonly manager: EntityManager,
    private readonly userService: UserService,
    private readonly tenantMemberService: TenantMemberService,
    private readonly jwtService: JwtService,
  ) {
    super(manager);
  }

  /** The refresh_tokens repository, inside ctx's transaction when there is one. */
  private refreshTokenRepo(ctx: AppContext): Repository<RefreshToken> {
    return this.repositoryOf(ctx, RefreshToken);
  }

  async login(ctx: AppContext, dto: Login): Promise<AuthResponse> {
    const user = await this.userService.findByLoginWithPassword(ctx, dto.username);
    const valid = await compare(dto.password, user?.password ?? DUMMY_HASH);
    if (!user || !valid) throw new UnauthorizedException("invalid credentials");
    return this.issueTokens(ctx, user);
  }

  /** Trades a valid refresh token for a new pair and revokes the old one. */
  async refresh(ctx: AppContext, token: string): Promise<AuthResponse> {
    const record = await this.refreshTokenRepo(ctx).findOneBy({ hash: hashToken(token), revokedAt: IsNull() });
    if (!record || record.expiresAt < new Date()) throw new UnauthorizedException("invalid refresh token");

    // Conditional revoke: of two concurrent refreshes with the same token, only one wins.
    const { affected } = await this.refreshTokenRepo(ctx).update(
      { id: record.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (!affected) throw new UnauthorizedException("invalid refresh token");

    const user = await this.userService.findByIdWithPassword(ctx, record.userId);
    if (!user) throw new UnauthorizedException("invalid refresh token");
    return this.issueTokens(ctx, user, record.tenantId);
  }

  /** Revokes the refresh token. Idempotent: an unknown or already revoked token is not an error. */
  async logout(ctx: AppContext, token: string): Promise<void> {
    await this.refreshTokenRepo(ctx).update({ hash: hashToken(token), revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /** The user and their membership of the session's tenant, with the tenant. */
  async me(ctx: AppContext): Promise<Me> {
    const user = await this.userService.findById(ctx, ctx.user.id);
    const member = (await this.tenantMemberService.findByUser(ctx, user.id)).find(
      (candidate) => candidate.tenantId === ctx.tenantId,
    );
    if (!member) throw new ForbiddenException("not a member of this tenant");
    return { user, member };
  }

  /**
   * Changes the user's own password after checking the current one, and revokes
   * every refresh token so sessions opened before the change don't outlive it.
   */
  async changeOwnPassword(ctx: AppContext, dto: ChangeOwnPassword): Promise<void> {
    const userId = ctx.user.id;
    const user = await this.userService.findByIdWithPassword(ctx, userId);
    if (!user || !(await compare(dto.currentPassword, user.password))) {
      throw new UnauthorizedException("current password is incorrect");
    }
    await this.userService.setPassword(ctx, userId, dto.newPassword);
    await this.refreshTokenRepo(ctx).update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /**
   * Signs a session in `tenantId`, or in the user's first tenant when none is
   * asked for. The role is read from the membership on every issue, so a role
   * change or removal takes effect on the next refresh.
   */
  private async issueTokens(ctx: AppContext, user: User, tenantId?: string | null): Promise<AuthResponse> {
    const members = await this.tenantMemberService.findByUser(ctx, user.id);
    const member = tenantId ? members.find((candidate) => candidate.tenantId === tenantId) : members[0];
    if (!member) throw new ForbiddenException("not a member of any tenant");

    const payload: AccessTokenPayload = { sub: user.id, tid: member.tenantId, role: member.role, name: user.name };
    const accessToken = await this.jwtService.signAsync(payload, { expiresIn: env.JWT_EXPIRES_IN_SECONDS });

    const refreshToken = randomBytes(32).toString("base64url");
    const refreshExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_EXPIRES_IN_SECONDS * 1000);
    await this.refreshTokenRepo(ctx).insert({
      userId: user.id,
      tenantId: member.tenantId,
      hash: hashToken(refreshToken),
      expiresAt: refreshExpiresAt,
    });

    const { password, memberships, ...publicUser } = user;
    return {
      accessToken,
      expiresAt: new Date(Date.now() + env.JWT_EXPIRES_IN_SECONDS * 1000),
      refreshToken,
      refreshExpiresAt,
      user: publicUser,
      member,
    };
  }
}
