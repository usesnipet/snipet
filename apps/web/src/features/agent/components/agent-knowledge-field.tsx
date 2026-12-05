import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { knowledgeBasePath } from "@/features/knowledge/lib/paths";
import { indexHealthOf } from "@/features/knowledge/lib/status";
import { ROUTES } from "@/routes";
import { useKnowledgeDocumentCounts, useListKnowledgeBases } from "@snipet/client";
import { ArrowUpRight } from "lucide-react";
import { useFormContext, useWatch } from "react-hook-form";
import { Link } from "react-router";

import type { AgentFormInput } from "../schemas";

/** The knowledge bases the agent searches, with its knowledge_search tool. */
export function AgentKnowledgeField() {
  const form = useFormContext<AgentFormInput>();
  const selected = useWatch({ control: form.control, name: "knowledgeBases" }) ?? [];
  const selectedIds = new Set(selected.map(({ knowledgeBaseId }) => knowledgeBaseId));
  const { data, isLoading } = useListKnowledgeBases({ take: 500, skip: 0 });
  const counts = useKnowledgeDocumentCounts();
  const knowledgeBases = data?.data ?? [];

  const toggle = (knowledgeBaseId: string, checked: boolean) =>
    form.setValue(
      "knowledgeBases",
      checked
        ? [...selected, { knowledgeBaseId }]
        : selected.filter((link) => link.knowledgeBaseId !== knowledgeBaseId),
      { shouldDirty: true },
    );

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-medium">Knowledge</h2>
        <p className="text-muted-foreground text-sm">
          Bases the agent searches before answering, citing what it finds.
        </p>
      </div>
      {isLoading ? (
        <Skeleton className="h-14" />
      ) : knowledgeBases.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-3 text-sm">
          No knowledge bases yet.{" "}
          <Link to={ROUTES.knowledgeBases} className="text-foreground font-medium hover:underline">
            Create one
          </Link>{" "}
          with your documents, then pick it here.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {knowledgeBases.map((knowledgeBase) => {
            const health = indexHealthOf(counts.data?.[knowledgeBase.id]);
            return (
              <li key={knowledgeBase.id} className="flex items-start gap-3 px-3 py-2.5">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <Checkbox
                    className="mt-0.5"
                    checked={selectedIds.has(knowledgeBase.id)}
                    onCheckedChange={(checked) => toggle(knowledgeBase.id, checked === true)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{knowledgeBase.name}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {health.indexed} {health.indexed === 1 ? "document" : "documents"} searchable
                      {knowledgeBase.description && ` · ${knowledgeBase.description}`}
                    </span>
                  </span>
                </label>
                <Link
                  to={knowledgeBasePath(knowledgeBase.id)}
                  className="text-muted-foreground hover:text-foreground mt-0.5 shrink-0"
                  aria-label={`Open ${knowledgeBase.name}`}
                  title="Open knowledge base"
                >
                  <ArrowUpRight className="size-4" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
