import { z } from "zod";

import { assignableRoleSchema, tenantSchema } from "../api/tenant.js";
import { avatarInputSchema } from "../schemas/data-url.js";

export const createTenantSchema = z.object({ name: z.string().trim().min(1, "Name is required").max(255) });
export type CreateTenant = z.infer<typeof createTenantSchema>;

/** PUT /tenants/:id, admins only: the name, and the picture as the agents' avatar is sent. */
export const updateTenantSchema = createTenantSchema.extend({ avatar: avatarInputSchema });
export type UpdateTenant = z.infer<typeof updateTenantSchema>;

export const inviteMemberSchema = z.object({ email: z.email().max(255), role: assignableRoleSchema });
export type InviteMember = z.infer<typeof inviteMemberSchema>;

/** A pending invite to the tenant; accepting or revoking it removes it. */
export const tenantInviteSchema = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  email: z.string(),
  role: assignableRoleSchema,
  expiresAt: z.coerce.date(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type TenantInvite = z.infer<typeof tenantInviteSchema>;

/** An invite sent to the signed-in user's email, with the tenant it's for. */
export const receivedInviteSchema = tenantInviteSchema.extend({ tenant: tenantSchema });
export type ReceivedInvite = z.infer<typeof receivedInviteSchema>;

/** What an invite token carries; readable without the key, so the page can show it before accepting. */
export interface InvitePayload {
  /** The invite's id: the token only works while the invite exists. */
  iid: string;
  tid: string;
  tenantName: string;
  email: string;
  role: z.infer<typeof assignableRoleSchema>;
}
