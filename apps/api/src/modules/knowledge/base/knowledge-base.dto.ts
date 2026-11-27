import { findKnowledgeBasesParamsSchema } from "@snipet/shared";
import { ILike } from "typeorm";

export { createKnowledgeBaseSchema, updateKnowledgeBaseSchema } from "@snipet/shared";

export const findKnowledgeBasesSchema = findKnowledgeBasesParamsSchema.transform(({ name, ...page }) => ({
  ...page,
  where: name ? { name: ILike(`%${name}%`) } : undefined,
  order: { createdAt: "DESC" as const },
}));
