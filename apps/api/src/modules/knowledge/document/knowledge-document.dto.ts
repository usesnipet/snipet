import { findKnowledgeDocumentsParamsSchema } from "@snipet/shared";

/** The base's id comes from the route, so the service adds it to `where`. */
export const findKnowledgeDocumentsSchema = findKnowledgeDocumentsParamsSchema.transform(
  ({ sourceId, status, ...page }) => ({
    ...page,
    where: { ...(sourceId && { sourceId }), ...(status && { status }) },
    order: { updatedAt: "DESC" as const },
  }),
);
