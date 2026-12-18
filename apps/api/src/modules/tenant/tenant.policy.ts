import { Injectable } from "@nestjs/common";

import type { UserEntity } from "../user/user.entity.js";

/**
 * What the edition allows around tenants. This one is self-host's: a single
 * tenant whose admin creates and manages every account. Enterprise provides
 * its own in place of it (see edition/edition.module.ts).
 */
@Injectable()
export class TenantPolicy {
  /**
   * Several tenants, which people join by invite. Accounts are then their
   * owners' own: a tenant admin changes roles and removes memberships, not users.
   */
  readonly multiTenant: boolean = false;

  /** Throws when `user` may not sign in, e.g. with an email not verified yet. */
  checkSignIn(_user: UserEntity): void {}
}
