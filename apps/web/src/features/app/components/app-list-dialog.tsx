import { DeleteDialog } from "@/components/confirm-dialog";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useClipboard } from "@/hooks/use-clipboard";
import { useDialog } from "@/lib/dialog";
import { useDeleteApp, useListAgents, useListApiKey, useListApps } from "@snipet/client";
import { MAX_TAKE } from "@snipet/shared";
import { Copy, Info, KeyRound, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { takesApiKeys } from "../capabilities";

import { AppDialogHeader } from "./app-dialog-header";
import { AppDialog, AppFormDialog, AppTokenDialog } from "./dialogs";

import type { App } from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";
import type { DialogInstanceProps } from "@/lib/dialog";

type AppListDialogProps = DialogInstanceProps<{
  manifest: AppManifest;
}>;

/** Every app of one kind, under what the kind is. */
export function AppListDialog({ manifest }: AppListDialogProps) {
  // Same query as the catalog page: already loaded when this opens, and in sync with it.
  const { data: allApps } = useListApps({ searchParams: { take: 500 } });
  const { data: agents } = useListAgents({ searchParams: { take: 500 } });
  // One request for every app's key count instead of one per row.
  const { data: apiKeys } = useListApiKey({ searchParams: { take: MAX_TAKE, skip: 0 } });
  const { openDialog } = useDialog();
  const apps = allApps?.data.filter((app) => app.appKey === manifest.key) ?? [];

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
      <AppDialogHeader
        manifest={manifest}
        title={`${manifest.name} apps`}
        description={manifest.description || "Where people chat with your agents."}
      />
      <DialogBody className="flex flex-col gap-2">
        {apps.length === 0 && (
          <p className="text-muted-foreground py-8 text-center text-sm">No {manifest.name} apps yet.</p>
        )}
        {apps.map((app) => (
          <AppRow
            key={app.id}
            app={app}
            manifest={manifest}
            agentName={agents?.data.find((agent) => agent.id === app.agentId)?.name}
            apiKeyCount={apiKeys?.data.filter((apiKey) => apiKey.appId === app.id).length}
          />
        ))}
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Close
          </Button>
        </DialogClose>
        <Button type="button" onClick={() => openDialog({ component: AppFormDialog, props: { manifest } })}>
          New app
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

type AppRowProps = {
  app: App;
  manifest: AppManifest;
  /** Undefined while agents load. */
  agentName?: string;
  /** Undefined while keys load. */
  apiKeyCount?: number;
};

/** One app with its agent, ID and key count; its name opens the details, the other actions live in the menu. */
function AppRow({ app, manifest, agentName, apiKeyCount }: AppRowProps) {
  const { openDialog } = useDialog();
  const { mutateAsync: deleteApp } = useDeleteApp();
  const { copy } = useClipboard();
  const hasApiKeys = takesApiKeys(manifest);

  const openDetails = () => openDialog({ component: AppDialog, props: { app, manifest } });
  const openEdit = () => openDialog({ component: AppFormDialog, props: { app, manifest } });
  const openTokenGenerate = () => openDialog({ component: AppTokenDialog, props: { app } });
  const openDelete = () =>
    openDialog({
      component: DeleteDialog,
      props: {
        title: "Delete app?",
        description: (
          <>
            <span className="font-medium text-foreground">{app.name}</span> and all its{" "}
            {hasApiKeys ? "API keys and chats" : "chats"} will be deleted. This action cannot be undone.
          </>
        ),
        confirmLabel: "Delete",
        onConfirm: () => deleteApp(app.id),
      },
    });

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="min-w-0 truncate rounded-sm text-left text-sm font-medium outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
          onClick={openDetails}
        >
          {app.name}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <IconAction tooltip="Copy app ID">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Copy ${app.name} app ID`}
              onClick={() => copy(app.id, { successTitle: "App ID copied", errorTitle: "Failed to copy app ID" })}
            >
              <Copy />
            </Button>
          </IconAction>
          <DropdownMenu>
            <IconAction tooltip="More actions">
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${app.name}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
            </IconAction>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={openDetails}>
                <Info />
                Details
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openEdit}>
                <Pencil />
                Edit
              </DropdownMenuItem>
              {hasApiKeys && (
                <DropdownMenuItem onClick={openTokenGenerate}>
                  <KeyRound />
                  Generate token
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={openDelete}>
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="text-muted-foreground flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs">
        {app.agentId ? (
          <span>Agent: {agentName ?? "…"}</span>
        ) : (
          <span className="text-amber-700 dark:text-amber-400">No agent</span>
        )}
        {hasApiKeys && apiKeyCount !== undefined && (
          <span className={apiKeyCount ? undefined : "text-amber-700 dark:text-amber-400"}>
            {apiKeyCount ? `${apiKeyCount} API ${apiKeyCount === 1 ? "key" : "keys"}` : "No API keys"}
          </span>
        )}
        <code className="min-w-0 truncate font-mono">{app.id}</code>
      </div>
    </div>
  );
}
