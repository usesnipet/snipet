import { DeleteDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { IconAction } from "@/components/icon-action";
import { SyncStatus } from "@/components/sync-status";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/hooks/use-toast";
import { useDialog } from "@/lib/dialog";
import { PencilIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";

import {
  isSyncInProgress,
  syncState,
  useDeleteKnowledgeSource,
  useKnowledgeSourceManifests,
  useSyncKnowledgeSource,
} from "@snipet/client";

import { UPLOAD_DRIVER } from "../lib/status";
import { SourceFormDialog } from "./dialogs";

import type { KnowledgeSource } from "@snipet/shared";

/** Where the base's documents come from, each with its last sync and the actions on it. */
export function SourcesList({ sources }: { sources: KnowledgeSource[] }) {
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {sources.map((source) => (
        <SourceRow key={source.id} source={source} />
      ))}
    </ul>
  );
}

function SourceRow({ source }: { source: KnowledgeSource }) {
  const { openDialog } = useDialog();
  const manifests = useKnowledgeSourceManifests();
  const { mutateAsync: sync, isPending: isSyncing } = useSyncKnowledgeSource();
  const { mutateAsync: remove } = useDeleteKnowledgeSource();
  const manifest = manifests.data?.find((m) => m.key === source.driver);
  const isUpload = source.driver === UPLOAD_DRIVER;

  // Pending or running: the row shows the last outcome until the worker ends this sync.
  const isSyncPending = isSyncing || (source.enabled && isSyncInProgress(source.status));
  const syncNow = async () => {
    await sync(source.id);
    toast({
      title: "Sync requested",
      description: "The source syncs in a few seconds; changed files are then indexed.",
    });
  };

  const openDelete = () =>
    openDialog({
      component: DeleteDialog,
      props: {
        title: "Remove source?",
        description: (
          <>
            Every document from <span className="font-medium text-foreground">{source.name}</span> leaves the base
            {isUpload ? " and the uploaded files are deleted" : "; the files at the source are not touched"}. This
            can&apos;t be undone.
          </>
        ),
        confirmLabel: "Remove source",
        onConfirm: () => remove(source.id),
      },
    });

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon name={manifest?.name ?? source.driver} icon={manifest?.icon} className="size-8" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{source.name}</span>
          {!source.enabled && !isUpload ? (
            <span className="text-muted-foreground shrink-0 text-xs font-normal">Paused</span>
          ) : null}
        </p>
        <div className="text-xs">
          {isUpload ? (
            <span className="text-muted-foreground">Files uploaded from the browser</span>
          ) : (
            <SyncStatus sync={syncState(source)} />
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {!isUpload ? (
          <>
            <IconAction tooltip="Sync now">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Sync ${source.name}`}
                disabled={isSyncPending}
                onClick={() => void syncNow()}
              >
                {isSyncPending ? <Spinner size="sm" /> : <RefreshCwIcon />}
              </Button>
            </IconAction>
            <IconAction tooltip="Edit">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Edit ${source.name}`}
                onClick={() =>
                  openDialog({
                    component: SourceFormDialog,
                    props: { knowledgeBaseId: source.knowledgeBaseId, source },
                  })
                }
              >
                <PencilIcon />
              </Button>
            </IconAction>
          </>
        ) : null}
        <IconAction tooltip="Remove">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${source.name}`}
            onClick={openDelete}
          >
            <Trash2Icon />
          </Button>
        </IconAction>
      </div>
    </li>
  );
}
