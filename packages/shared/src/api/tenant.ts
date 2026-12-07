import { z } from "zod";

import { paginatedSchema, paginationParamsSchema } from "./pagination.js";
import { createUserSchema, updateUserSchema, userSchema } from "./user.js";

export enum Role {
  User = "user",
  Admin = "admin",
}

export const roleSchema = z.enum(Role);

/** An isolated space: every agent, app, connection and setting belongs to one. Self-host has a single one. */
export const tenantSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Public URL of the workspace's picture. */
  avatar: z.url().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Tenant = z.infer<typeof tenantSchema>;

/** A user's place in a tenant, with their role there. `user` and `tenant` are included where a route says so. */
export const tenantMemberSchema = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  userId: z.uuid(),
  role: roleSchema,
  user: userSchema.optional(),
  tenant: tenantSchema.optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type TenantMember = z.infer<typeof tenantMemberSchema>;

export const paginatedTenantMemberSchema = paginatedSchema(tenantMemberSchema);

/** Self-host: the admin creates the user and their membership in one go. */
export const createTenantMemberSchema = createUserSchema.extend({ role: roleSchema });
export type CreateTenantMember = z.infer<typeof createTenantMemberSchema>;

/** The role, and the user's own fields, which only the self-host admin may change. */
export const updateTenantMemberSchema = updateUserSchema.extend({ role: roleSchema.optional() });
export type UpdateTenantMember = z.infer<typeof updateTenantMemberSchema>;

export const findTenantMembersParamsSchema = paginationParamsSchema.extend({
  username: z.string().optional(),
});
export type FindTenantMembersParams = z.infer<typeof findTenantMembersParamsSchema>;
