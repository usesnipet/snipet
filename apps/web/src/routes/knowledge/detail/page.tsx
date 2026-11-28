import { DeleteDialog } from "@/components/confirm-dialog";
import { Page, PageActions, PageLeftActions } from "@/components/page";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KnowledgeBaseFormDialog, SourceFormDialog } from "@/features/knowledge/components/dialogs";
import { DocumentsTable } from "@/features/knowledge/components/documents-table";
import { IndexHealthBar, IndexHealthLegend } from "@/features/knowledge/components/index-health";
import { SearchPanel } from "@/features/knowledge/components/search-panel";
import { SourcesList } from "@/features/knowledge/components/sources-list";
import { indexHealthOf } from "@/features/knowledge/lib/status";
import { useUploadFiles } from "@/features/knowledge/lib/use-upload-files";
import { useDialog } from "@/lib/dialog";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/routes";
import {
  ArrowLeft,
  CloudDownload,
  MoreHorizontal,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RotateCw,
  Trash2Icon,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import {
  useDeleteKnowledgeBase,
  useKnowledgeBase,
  useKnowledgeDocumentCounts,
  useListKnowledgeSources,
  useRetryKnowledgeDocuments,
  useSetKnowledgeBaseIndexingPaused,
} from "@snipet/client";

import type { KnowledgeBase } from "@snipet/shared";

/**
 * The formats xberg reads into text, offered by the picker; a drop can still
 * bring others (they fail with a reason). Left out: images, audio and video
 * (OCR and transcription aren't set up), archives (only the first file would
 * be read) and LaTeX (it came out empty).
 */
const ACCEPTED_FILES = [
  // Documents
  ".pdf",
  ".docx",
  ".doc",
  ".odt",
  ".rtf",
  ".pages",
  ".epub",
  // Spreadsheets and presentations
  ".xlsx",
  ".xls",
  ".ods",
  ".numbers",
  ".pptx",
  ".ppt",
  ".odp",
  ".key",
  // Text and markup
  ".md",
  ".markdown",
  ".mdx",
  ".txt",
  ".log",
  ".html",
  ".htm",
  ".xml",
  ".rst",
  ".adoc",
  ".org",
  ".vtt",
  // Data
  ".csv",
  ".tsv",
  ".json",
  ".yaml",
  ".yml",
  ".toml",
  ".ipynb",
  ".bib",
  // Email
  ".eml",
  ".msg",
].join(",");

export const KnowledgeBasePage = () => {
  const { knowledgeBaseId = "" } = useParams();
  const knowledgeBase = useKnowledgeBase(knowledgeBaseId);
  const title = knowledgeBase.data?.name ?? "Knowledge base";

  return (
    <Page
      title={title}
      description={knowledgeBase.data?.description || "Documents in this base, and the sources that keep them in sync."}
      documentTitle={title}
    >
      <PageLeftActions>
        <Button asChild variant="ghost" size="icon" aria-label="Back to knowledge bases" className="mt-0.5">
          <Link to={ROUTES.knowledgeBases}>
            <ArrowLeft />
          </Link>
        </Button>
      </PageLeftActions>
      {knowledgeBase.data ? (
        <KnowledgeBaseContent knowledgeBase={knowledgeBase.data} />
      ) : knowledgeBase.isError ? (
        <p className="text-destructive text-sm">
          This knowledge base couldn&apos;t be loaded.{" "}
          <Link to={ROUTES.knowledgeBases} className="underline">
            Back to knowledge bases
          </Link>
        </p>
      ) : (
        <div className="space-y-6" role="status">
          <span className="sr-only">Loading</span>
          <Skeleton className="h-16" />
          <Skeleton className="h-64" />
        </div>
      )}
    </Page>
  );
};

function KnowledgeBaseContent({ knowledgeBase }: { knowledgeBase: KnowledgeBase }) {
  const { openDialog } = useDialog();
  const navigate = useNavigate();
  const sourcesQuery = useListKnowledgeSources(knowledgeBase.id);
  const sources = sourcesQuery.data?.data ?? [];
  const counts = useKnowledgeDocumentCounts();
  const health = indexHealthOf(counts.data?.[knowledgeBase.id]);
  const { mutateAsync: deleteKnowledgeBase } = useDeleteKnowledgeBase();
  const { mutate: retryFailed, isPending: isRetrying } = useRetryKnowledgeDocuments();
  const { mutate: setIndexingPaused, isPending: isTogglingPause } = useSetKnowledgeBaseIndexingPaused();
  const isPaused = knowledgeBase.indexingPaused;
  const togglePause = () => setIndexingPaused({ id: knowledgeBase.id, indexingPaused: !isPaused });
  const { uploadFiles, isUploading, remaining } = useUploadFiles(knowledgeBase.id, sources);
  const fileInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState("documents");

  const openConnect = () => openDialog({ component: SourceFormDialog, props: { knowledgeBaseId: knowledgeBase.id } });
  const pickFiles = () => fileInput.current?.click();
  const addFiles = (files: File[]) => {
    setTab("documents");
    void uploadFiles(files);
  };

  const openDelete = () =>
    openDialog({
      component: DeleteDialog,
      props: {
        title: "Delete knowledge base?",
        description: (
          <>
            <span className="font-medium text-foreground">{knowledgeBase.name}</span>, its sources and every indexed
            document are deleted, and agents using it stop finding them. Files at connected sources are not touched.
          </>
        ),
        confirmLabel: "Delete knowledge base",
        onConfirm: async () => {
          await deleteKnowledgeBase(knowledgeBase.id);
          navigate(ROUTES.knowledgeBases);
        },
      },
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <PageActions>
        <Button variant="outline" onClick={openConnect}>
          <CloudDownload className="size-4" /> Connect source
        </Button>
        <Button onClick={pickFiles} disabled={isUploading}>
          {isUploading ? <Spinner size="sm" /> : <Upload className="size-4" />}
          {isUploading ? `Uploading ${remaining}…` : "Upload files"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => openDialog({ component: KnowledgeBaseFormDialog, props: { knowledgeBase } })}
            >
              <PencilIcon /> Edit details
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isTogglingPause} onSelect={togglePause}>
              {isPaused ? <PlayIcon /> : <PauseIcon />} {isPaused ? "Resume indexing" : "Pause indexing"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive [&_svg]:text-destructive"
              onSelect={openDelete}
            >
              <Trash2Icon /> Delete knowledge base
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageActions>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPTED_FILES}
        className="hidden"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />

      <section aria-label="Indexing" className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="text-sm">
            <span className="text-2xl font-semibold tabular-nums tracking-tight">{health.indexed}</span>
            <span className="text-muted-foreground">
              {" "}
              of {health.total} {health.total === 1 ? "document" : "documents"} searchable
            </span>
            {health.total ? (
              <span className="text-muted-foreground tabular-nums">
                {" "}
                · {Math.round((health.indexed / health.total) * 100)}%
              </span>
            ) : null}
          </p>
          <p className="text-muted-foreground text-xs">
            Embedded with <span className="text-foreground">{knowledgeBase.embeddingModel}</span>,{" "}
            {knowledgeBase.dimensions} dimensions
          </p>
        </div>
        <IndexHealthBar health={health} isPaused={isPaused} className="h-2" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <IndexHealthLegend health={health} isPaused={isPaused} />
          {isPaused ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground -my-1 h-7"
              disabled={isTogglingPause}
              onClick={togglePause}
            >
              <PlayIcon className="size-3.5" /> Indexing paused · Resume
            </Button>
          ) : null}
          {health.failed > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground -my-1 h-7"
              disabled={isRetrying}
              onClick={() => retryFailed({ knowledgeBaseId: knowledgeBase.id })}
            >
              <RotateCw className="size-3.5" /> Retry {health.failed} failed
            </Button>
          ) : null}
        </div>
      </section>

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="sources">
            Sources
            {sources.length ? <span className="text-muted-foreground ml-1 tabular-nums">{sources.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="search">Test search</TabsTrigger>
        </TabsList>
        <TabsContent value="documents" className="flex min-h-0 flex-1 flex-col">
          <FileDropZone onFiles={addFiles}>
            {health.total === 0 && !sourcesQuery.isLoading ? (
              <EmptyDocuments onUpload={pickFiles} onConnect={openConnect} />
            ) : (
              <DocumentsTable knowledgeBaseId={knowledgeBase.id} sources={sources} />
            )}
          </FileDropZone>
        </TabsContent>
        <TabsContent value="sources">
          {sources.length ? (
            <SourcesList sources={sources} />
          ) : (
            <p className="text-muted-foreground text-sm">
              No sources yet. Upload files or connect a source to fill this base.
            </p>
          )}
        </TabsContent>
        <TabsContent value="search">
          <SearchPanel knowledgeBaseId={knowledgeBase.id} isEmpty={health.indexed === 0} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** Takes files dropped anywhere over its content, with an outline that says so while dragging. */
function FileDropZone({ onFiles, children }: { onFiles: (files: File[]) => void; children: React.ReactNode }) {
  const [isDragging, setIsDragging] = useState(false);
  // dragenter/leave fire for every child crossed; the counter knows when the pointer really left.
  const depth = useRef(0);
  const hasFiles = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={(event) => {
        if (!hasFiles(event)) return;
        depth.current++;
        setIsDragging(true);
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setIsDragging(false);
      }}
      onDragOver={(event) => {
        if (hasFiles(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setIsDragging(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {children}
      <div
        aria-hidden
        className={cn(
          "border-primary bg-background/85 pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg border-2 border-dashed opacity-0 transition-opacity motion-reduce:transition-none",
          isDragging && "opacity-100",
        )}
      >
        <p className="flex items-center gap-2 text-sm font-medium">
          <Upload className="size-4" /> Drop to add to this base
        </p>
      </div>
    </div>
  );
}

/** A base with nothing in it yet: the two ways in, and a reminder that dropping works too. */
function EmptyDocuments({ onUpload, onConnect }: { onUpload: () => void; onConnect: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-lg border border-dashed px-6 py-16 text-center">
      <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-lg">
        <Upload className="size-5" />
      </span>
      <div className="max-w-md space-y-1">
        <p className="font-medium">Add documents to this base</p>
        <p className="text-muted-foreground text-sm text-pretty">
          Drop files here, or connect a source to keep a whole folder in sync. Markdown, text, HTML, PDF and Word files
          are supported.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onUpload}>
          <Upload className="size-4" /> Upload files
        </Button>
        <Button variant="outline" onClick={onConnect}>
          <CloudDownload className="size-4" /> Connect source
        </Button>
      </div>
    </div>
  );
}
