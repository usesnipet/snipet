import { Role } from "../api/tenant.js";

/** Each role's rank: a role can do whatever a lower one can. */
const ROLE_RANK: Record<Role, number> = {
  [Role.User]: 0,
  [Role.Maintainer]: 1,
  [Role.Admin]: 2,
  [Role.Root]: 3,
};

/** Whether `role` is at least `minimum`; with no `minimum`, whether there is a role at all. */
export function hasRole(role: Role | null | undefined, minimum?: Role): boolean {
  if (!role) return false;
  return !minimum || ROLE_RANK[role] >= ROLE_RANK[minimum];
}
