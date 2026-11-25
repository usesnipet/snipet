import { CatalogList, CatalogListSkeleton } from "@/components/catalog";
import { Page, PageActions } from "@/components/page";
import { Button } from "@/components/ui/button";
import { KnowledgeBaseFormDialog } from "@/features/knowledge/components/dialogs";
import { KnowledgeBaseCard } from "@/features/knowledge/components/knowledge-base-card";
import { knowledgeBasePath } from "@/features/knowledge/lib/paths";
import { indexHealthOf } from "@/features/knowledge/lib/status";
import { useDialog } from "@/lib/dialog";
import { BookOpen, Plus } from "lucide-react";
import { useNavigate } from "react-router";

import { useKnowledgeDocumentCounts, useListKnowledgeBases } from "@snipet/client";

export const KnowledgeBasesPage = () => {
  const { openDialog } = useDialog();
  const knowledgeBases = useListKnowledgeBases({ take: 100, skip: 0 });
  const counts = useKnowledgeDocumentCounts();
  const navigate = useNavigate();
  const openCreate = () =>
    openDialog({
      component: KnowledgeBaseFormDialog,
      props: { onCreated: (knowledgeBase) => navigate(knowledgeBasePath(knowledgeBase.id)) },
    });

  let content;
  if (knowledgeBases.isLoading) content = <CatalogListSkeleton size="md" />;
  else if (knowledgeBases.isError) {
    content = (
      <p className="text-destructive text-sm">
        Couldn&apos;t load the knowledge bases.{" "}
        <button type="button" className="underline" onClick={() => void knowledgeBases.refetch()}>
          Try again
        </button>
      </p>
    );
  } else if (!knowledgeBases.data?.data.length) content = <EmptyState onCreate={openCreate} />;
  else {
    content = (
      <CatalogList
        size="md"
        items={knowledgeBases.data.data}
        emptyMessage=""
        renderItem={(knowledgeBase) => (
          <KnowledgeBaseCard knowledgeBase={knowledgeBase} health={indexHealthOf(counts.data?.[knowledgeBase.id])} />
        )}
      />
    );
  }

  return (
    <Page
      title="Knowledge"
      description="Documents your agents can search: upload files or connect a bucket, and they stay indexed as they change."
      documentTitle="Knowledge"
    >
      <PageActions>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> New knowledge base
        </Button>
      </PageActions>
      {content}
    </Page>
  );
};

/** Nothing yet: say what a base is for and offer the one way to start. */
function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed p-8">
      <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-lg">
        <BookOpen className="size-5" />
      </span>
      <div className="max-w-lg space-y-1">
        <p className="font-medium">Create your first knowledge base</p>
        <p className="text-muted-foreground text-sm text-pretty">
          Group documents by topic, like product docs or contracts. Each base is searched on its own, so an agent only
          sees the bases you give it.
        </p>
      </div>
      <Button onClick={onCreate}>
        <Plus className="size-4" /> New knowledge base
      </Button>
    </div>
  );
}
