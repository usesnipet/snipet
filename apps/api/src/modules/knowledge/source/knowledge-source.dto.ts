import { findKnowledgeSourcesParamsSchema } from "@snipet/shared";

export { createKnowledgeSourceSchema, updateKnowledgeSourceSchema } from "@snipet/shared";

export const findKnowledgeSourcesSchema = findKnowledgeSourcesParamsSchema.transform(
  ({ knowledgeBaseId, ...page }) => ({
    ...page,
    where: knowledgeBaseId ? { knowledgeBaseId } : undefined,
    order: { createdAt: "DESC" as const },
  }),
);
