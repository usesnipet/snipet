import { findTenantMembersParamsSchema } from "@snipet/shared";
import { ILike } from "typeorm";

export { createTenantMemberSchema, updateTenantMemberSchema } from "@snipet/shared";

export const findTenantMembersSchema = findTenantMembersParamsSchema.transform(({ username, ...page }) => ({
  ...page,
  where: username ? { user: { username: ILike(`%${username}%`) } } : undefined,
  order: { createdAt: "DESC" as const },
}));
