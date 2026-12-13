import { ForbiddenException, Injectable } from "@nestjs/common";

import { TenantPolicy } from "#src/modules/tenant/tenant.policy.js";

import type { UserEntity } from "#src/modules/user/user.entity.js";

/** Several tenants, joined by signup and invites; an account with an email signs in once it's verified. */
@Injectable()
export class CloudTenantPolicy extends TenantPolicy {
  override readonly multiTenant = true;

  /** Accounts without an email (the root, users from before) were made by an admin, not signed up. */
  override checkSignIn(user: UserEntity): void {
    if (user.email && !user.emailVerifiedAt) throw new ForbiddenException("email not verified");
  }
}
