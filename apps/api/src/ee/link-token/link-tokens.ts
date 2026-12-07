import { env } from "#src/env.js";
import { BadRequestException, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHmac } from "node:crypto";

/** What a link token is for; each is signed with its own key. */
export type LinkPurpose = "verify-email" | "invite" | "reset-password";

/** The key for `purpose`, derived from JWT_SECRET: a link token never passes for an access token or another purpose's. */
const secretOf = (purpose: LinkPurpose) => createHmac("sha256", env.JWT_SECRET).update(purpose).digest("hex");

/**
 * Signed, expiring tokens for links sent by email. Stateless: one can't be
 * revoked before it expires, and using it twice does what using it once does.
 */
@Injectable()
export class LinkTokens {
  constructor(private readonly jwtService: JwtService) {}

  sign(purpose: LinkPurpose, payload: object, expiresInSeconds: number): Promise<string> {
    return this.jwtService.signAsync(payload, { secret: secretOf(purpose), expiresIn: expiresInSeconds });
  }

  /** The payload; throws 400 when the token is invalid, expired or for another purpose. */
  async verify<T extends object>(purpose: LinkPurpose, token: string): Promise<T> {
    try {
      return await this.jwtService.verifyAsync<T>(token, { secret: secretOf(purpose) });
    } catch {
      throw new BadRequestException("invalid or expired link");
    }
  }
}
