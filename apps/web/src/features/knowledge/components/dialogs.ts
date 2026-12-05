import { lazyNamed } from "@/lib/lazy-named";

/** This feature's dialogs, loaded on first open; `DialogContainer` renders them under `Suspense`. */
export const KnowledgeBaseFormDialog = lazyNamed(
  () => import("./knowledge-base-form-dialog"),
  "KnowledgeBaseFormDialog",
);
export const SourceFormDialog = lazyNamed(() => import("./source-form-dialog"), "SourceFormDialog");
