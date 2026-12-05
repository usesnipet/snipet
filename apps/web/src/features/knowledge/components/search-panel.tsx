import { Button } from "@/components/ui/button";
import { InputSearch } from "@/components/ui/input-search";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useSearchKnowledgeBase } from "@snipet/client";
import { ExternalLink } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { KnowledgeSearchHit } from "@snipet/shared";

/** As many chunks as an agent gets by default, so the test shows what it would see. */
const RESULT_LIMIT = 8;

/** Tests the base: the chunks an agent would get for a query, best first. */
export function SearchPanel({ knowledgeBaseId, isEmpty }: { knowledgeBaseId: string; isEmpty: boolean }) {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const search = useSearchKnowledgeBase(knowledgeBaseId, query, RESULT_LIMIT);

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(draft.trim());
        }}
      >
        <div className="flex-1">
          <InputSearch
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask something an agent would ask this base…"
            aria-label="Search query"
            maxLength={2000}
          />
        </div>
        <Button type="submit" disabled={!draft.trim() || search.isFetching}>
          {search.isFetching ? <Spinner size="sm" /> : null}
          Search
        </Button>
      </form>

      {!query ? (
        <p className="text-muted-foreground text-sm text-pretty">
          {isEmpty
            ? "Nothing is searchable yet: add documents and wait for them to be indexed."
            : "Combines meaning (embeddings) and exact words (BM25), like your agents' searches. Try a question, and a rare term such as a code or a name."}
        </p>
      ) : search.isError ? (
        <p className="text-destructive text-sm">Search failed: {search.error.message}</p>
      ) : !search.data ? (
        <div className="space-y-3" role="status">
          <span className="sr-only">Searching</span>
          {Array.from({ length: RESULT_LIMIT }).map((_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
      ) : search.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No chunks found for “{query}”.</p>
      ) : (
        <ol className={cn("space-y-3 transition-opacity", search.isFetching && "opacity-60")} aria-label="Results">
          {search.data.map((hit, index) => (
            <SearchResult key={`${hit.documentId}:${index}`} hit={hit} rank={index + 1} query={query} />
          ))}
        </ol>
      )}
    </div>
  );
}

/** One chunk: where it comes from, its score, and its text with the query's words marked. */
function SearchResult({ hit, rank, query }: { hit: KnowledgeSearchHit; rank: number; query: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isClamped, setIsClamped] = useState(false);
  const contentRef = useRef<HTMLParagraphElement>(null);
  // Offer "show full" only when the clamp actually cut the text.
  useLayoutEffect(() => {
    const element = contentRef.current;
    if (element && !isExpanded) setIsClamped(element.scrollHeight > element.clientHeight);
  }, [hit.content, isExpanded]);
  const location = [hit.heading, hit.page != null && `page ${hit.page}`].filter(Boolean).join(" · ");

  return (
    <li className="rounded-lg border p-4">
      <div className="flex items-start gap-3">
        <span className="bg-muted text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium tabular-nums">
          {rank}
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <p className="min-w-0 truncate text-sm font-medium">
              {hit.url ? (
                <a
                  href={hit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  {hit.title} <ExternalLink className="text-muted-foreground size-3" />
                </a>
              ) : (
                hit.title
              )}
              {location && <span className="text-muted-foreground font-normal"> — {location}</span>}
            </p>
            <span
              className="text-muted-foreground text-xs tabular-nums"
              title="Fused rank score (RRF); compare within one search only"
            >
              score {hit.score.toFixed(3)}
            </span>
          </div>
          <p
            ref={contentRef}
            className={cn(
              "text-muted-foreground text-sm whitespace-pre-wrap wrap-break-word",
              !isExpanded && "line-clamp-4",
            )}
          >
            <Highlighted text={hit.content} query={query} />
          </p>
          {(isClamped || isExpanded) && (
            <button
              type="button"
              className="text-xs font-medium hover:underline"
              onClick={() => setIsExpanded((expanded) => !expanded)}
            >
              {isExpanded ? "Show less" : "Show full chunk"}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/** `text` with the query's whole words (3+ characters) marked, ignoring case; short ones like "de" would mark everything. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const words = query
    .split(/\s+/)
    .filter((word) => word.length > 2)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return text;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${words.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  // split with a capture group puts the matches at the odd indexes.
  return text.split(pattern).map((part, index) =>
    index % 2 ? (
      <mark key={index} className="bg-primary/15 text-foreground rounded-sm px-0.5">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
