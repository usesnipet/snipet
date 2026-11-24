import {
  findKnowledgeBasesParamsSchema,
  findKnowledgeDocumentsParamsSchema,
  findKnowledgeSourcesParamsSchema,
} from "@snipet/shared";
import { ILike } from "typeorm";

export {
  createKnowledgeBaseSchema,
  createKnowledgeSourceSchema,
  updateKnowledgeBaseSchema,
  updateKnowledgeSourceSchema,
} from "@snipet/shared";

export const findKnowledgeBasesSchema = findKnowledgeBasesParamsSchema.transform(({ name, ...page }) => ({
  ...page,
  where: name ? { name: ILike(`%${name}%`) } : undefined,
  order: { createdAt: "DESC" as const },
}));

export const findKnowledgeSourcesSchema = findKnowledgeSourcesParamsSchema.transform(
  ({ knowledgeBaseId, ...page }) => ({
    ...page,
    where: knowledgeBaseId ? { knowledgeBaseId } : undefined,
    order: { createdAt: "DESC" as const },
  }),
);

/** The base's id comes from the route, so the service adds it to `where`. */
export const findKnowledgeDocumentsSchema = findKnowledgeDocumentsParamsSchema.transform(
  ({ sourceId, status, ...page }) => ({
    ...page,
    where: { ...(sourceId && { sourceId }), ...(status && { status }) },
    order: { updatedAt: "DESC" as const },
  }),
);
