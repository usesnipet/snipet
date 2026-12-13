import { DeleteDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDialog } from "@/lib/dialog";
import { cn } from "@/lib/utils";
import { RotateCw, Trash2Icon } from "lucide-react";
import moment from "moment";
import { useState } from "react";

import { useDeleteKnowledgeDocument, useListKnowledgeDocuments, useRetryKnowledgeDocuments } from "@snipet/client";
import { KnowledgeDocumentStatus } from "@snipet/shared";

import { DOCUMENT_STATUS_LABELS, UPLOAD_DRIVER } from "../lib/status";

import type { DataTableColumn, DataTablePagination } from "@/components/data-table";
import type { KnowledgeDocument, KnowledgeSource } from "@snipet/shared";

const STATUS_DOT: Record<KnowledgeDocumentStatus, string> = {
  [KnowledgeDocumentStatus.PENDING]: "bg-amber-500",
  [KnowledgeDocumentStatus.EXTRACTING]: "bg-amber-500 animate-pulse",
  [KnowledgeDocumentStatus.EXTRACTED]: "bg-amber-500",
  [KnowledgeDocumentStatus.EMBEDDING]: "bg-amber-500 animate-pulse",
  [KnowledgeDocumentStatus.INDEXED]: "bg-emerald-500",
  [KnowledgeDocumentStatus.FAILED]: "bg-destructive",
  [KnowledgeDocumentStatus.DELETED]: "bg-muted-foreground",
};

/** The statuses offered in the filter; removing ones vanish within seconds, so they aren't worth filtering. */
const FILTERABLE_STATUSES = [
  KnowledgeDocumentStatus.INDEXED,
  KnowledgeDocumentStatus.PENDING,
  KnowledgeDocumentStatus.EXTRACTING,
  KnowledgeDocumentStatus.EXTRACTED,
  KnowledgeDocumentStatus.EMBEDDING,
  KnowledgeDocumentStatus.FAILED,
];

const ALL = "all";

/**
 * While the file is read, a note (the extraction gives no progress); while
 * its chunks are embedded, how many are done, with a bar.
 */
function IndexingProgress({ document }: { document: KnowledgeDocument }) {
  const { status, chunksTotal, chunksEmbedded } = document;
  if (status === KnowledgeDocumentStatus.EXTRACTING) {
    return <span className="text-muted-foreground text-xs">Reading the file…</span>;
  }
  if (status !== KnowledgeDocumentStatus.EMBEDDING || chunksTotal === null) return null;
  const percent = chunksTotal ? Math.round((chunksEmbedded / chunksTotal) * 100) : 100;
  return (
    <span className="text-muted-foreground flex items-center gap-2 text-xs">
      <Progress value={percent} className="h-1 w-24" aria-label={`${percent}% indexed`} />
      <span className="tabular-nums">
        {percent}% · {chunksEmbedded}/{chunksTotal} chunks
      </span>
    </span>
  );
}

/** Status with a dot; a failure says why, since that's what tells someone what to fix. */
function DocumentStatus({ document }: { document: KnowledgeDocument }) {
  const isFailed = document.status === KnowledgeDocumentStatus.FAILED;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className={cn("flex items-center gap-1.5 text-sm", isFailed && "text-destructive")}>
        <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[document.status])} />
        {DOCUMENT_STATUS_LABELS[document.status]}
      </span>
      <IndexingProgress document={document} />
      {isFailed && document.error ? (
        <span className="text-muted-foreground line-clamp-2 max-w-sm text-xs" title={document.error}>
          {document.error}
        </span>
      ) : null}
    </div>
  );
}

function RemoveDocument({ document }: { document: KnowledgeDocument }) {
  const { openDialog } = useDialog();
  const { mutateAsync: remove } = useDeleteKnowledgeDocument();
  return (
    <IconAction tooltip="Remove file">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${document.title}`}
        onClick={() =>
          openDialog({
            component: DeleteDialog,
            props: {
              title: "Remove file?",
              description: (
                <>
                  <span className="font-medium text-foreground">{document.title}</span> leaves the base and agents stop
                  finding it. The uploaded file is deleted.
                </>
              ),
              confirmLabel: "Remove file",
              onConfirm: () => remove({ sourceId: document.sourceId, documentId: document.id }),
            },
          })
        }
      >
        <Trash2Icon />
      </Button>
    </IconAction>
  );
}

/** Queues a failed document again, for a failure the file didn't cause (the provider was down, say). */
function RetryDocument({ document }: { document: KnowledgeDocument }) {
  const { mutate: retry, isPending } = useRetryKnowledgeDocuments();
  return (
    <IconAction tooltip="Retry indexing">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Retry ${document.title}`}
        disabled={isPending}
        onClick={() => retry({ knowledgeBaseId: document.knowledgeBaseId, documentId: document.id })}
      >
        <RotateCw />
      </Button>
    </IconAction>
  );
}

/** The base's documents, newest change first, filterable by status and source. */
export function DocumentsTable({ knowledgeBaseId, sources }: { knowledgeBaseId: string; sources: KnowledgeSource[] }) {
  const [status, setStatus] = useState<string>(ALL);
  const [sourceId, setSourceId] = useState<string>(ALL);
  const sourcesById = new Map(sources.map((source) => [source.id, source]));

  const useDocumentsQuery = (pagination: DataTablePagination) =>
    useListKnowledgeDocuments(knowledgeBaseId, {
      ...pagination,
      status: status === ALL ? undefined : (status as KnowledgeDocumentStatus),
      sourceId: sourceId === ALL ? undefined : sourceId,
    });

  const columns: DataTableColumn<KnowledgeDocument>[] = [
    {
      id: "title",
      header: "Document",
      cell: (document) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-medium" title={document.externalId}>
            {document.title}
          </span>
          <span className="text-muted-foreground truncate text-xs">
            {sourcesById.get(document.sourceId)?.name ?? "Unknown source"}
          </span>
        </div>
      ),
      className: "max-w-0 w-1/2",
    },
    { id: "status", header: "Status", cell: (document) => <DocumentStatus document={document} /> },
    {
      id: "updated",
      header: "Updated",
      cell: (document) => (
        <span className="text-muted-foreground whitespace-nowrap text-sm" title={document.updatedAt.toLocaleString()}>
          {moment(document.updatedAt).fromNow()}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      headerClassName: "w-0",
      className: "text-right",
      cell: (document) => (
        <div className="flex justify-end gap-1">
          {document.status === KnowledgeDocumentStatus.FAILED ? <RetryDocument document={document} /> : null}
          {/* Only uploads can be removed here: a synced document comes back with the next sync. */}
          {sourcesById.get(document.sourceId)?.driver === UPLOAD_DRIVER &&
          document.status !== KnowledgeDocumentStatus.DELETED ? (
            <RemoveDocument document={document} />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            {FILTERABLE_STATUSES.map((value) => (
              <SelectItem key={value} value={value}>
                {DOCUMENT_STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {sources.length > 1 ? (
          <Select value={sourceId} onValueChange={setSourceId}>
            <SelectTrigger className="w-48" aria-label="Filter by source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All sources</SelectItem>
              {sources.map((source) => (
                <SelectItem key={source.id} value={source.id}>
                  {source.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      <DataTable
        // A new filter starts from the first page.
        key={`${status}-${sourceId}`}
        columns={columns}
        useQuery={useDocumentsQuery}
        getRowKey={(document) => document.id}
        emptyMessage="No documents match these filters."
      />
    </div>
  );
}
