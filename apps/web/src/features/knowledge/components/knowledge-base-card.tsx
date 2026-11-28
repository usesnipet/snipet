import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Link } from "react-router";
import { BookOpen } from "lucide-react";

import { knowledgeBasePath } from "../lib/paths";
import { IndexHealthBar, IndexHealthLegend } from "./index-health";

import type { IndexHealth } from "../lib/status";
import type { KnowledgeBase } from "@snipet/shared";

/** A base in the list: what it's about, its model, and how much of it is ready to search. */
export function KnowledgeBaseCard({ knowledgeBase, health }: { knowledgeBase: KnowledgeBase; health: IndexHealth }) {
  return (
    <Card className="has-[a:focus-visible]:border-ring has-[a:focus-visible]:ring-ring relative flex h-full flex-col gap-4 p-5 transition-colors hover:border-primary/40 has-[a:focus-visible]:ring-1">
      <div className="flex items-center gap-3">
        <span className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg">
          <BookOpen className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold leading-tight">
            {/* The link covers the card, so the whole card opens the base. */}
            <Link
              to={knowledgeBasePath(knowledgeBase.id)}
              className="outline-none after:absolute after:inset-0 after:content-['']"
            >
              {knowledgeBase.name}
            </Link>
          </h2>
        </div>
        <Badge variant="outline" className="text-muted-foreground max-w-[45%] shrink-0 truncate font-normal">
          {knowledgeBase.embeddingModel}
        </Badge>
      </div>
      <p className="text-muted-foreground line-clamp-2 min-h-10 text-sm" title={knowledgeBase.description}>
        {knowledgeBase.description || "No description."}
      </p>
      <div className="mt-auto space-y-2">
        <IndexHealthBar health={health} isPaused={knowledgeBase.indexingPaused} />
        <IndexHealthLegend health={health} isPaused={knowledgeBase.indexingPaused} />
      </div>
    </Card>
  );
}
