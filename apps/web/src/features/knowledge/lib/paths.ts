import { ROUTES } from "@/routes";
import { applyPathParams } from "@snipet/client";

export const knowledgeBasePath = (knowledgeBaseId: string) =>
  applyPathParams(ROUTES.knowledgeBase, { knowledgeBaseId });
