import { CatalogCard, CatalogList, CatalogListSkeleton } from "@/components/catalog";
import { DeleteDialog } from "@/components/confirm-dialog";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputSearch } from "@/components/ui/input-search";
import { useClipboard } from "@/hooks/use-clipboard";
import { useDialog } from "@/lib/dialog";
import { Icon } from "@/components/icon";
import { useAppManifests, useDeleteApp, useListAgents, useListApiKey, useListApps } from "@snipet/client";
import { MAX_TAKE } from "@snipet/shared";
import { Copy, KeyRound, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { takesApiKeys } from "../capabilities";

import { AppDialog, AppFormDialog, AppTokenDialog } from "./dialogs";

import type { App } from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";

/** Below this many apps the search box is noise: every card fits on screen. */
const SEARCH_MIN_APPS = 7;

export function AppCatalog() {
  const { openDialog } = useDialog();
  const appsQuery = useListApps({ searchParams: { take: 500 } });
  // One request for every app's key count instead of one per card.
  const apiKeysQuery = useListApiKey({ searchParams: { take: MAX_TAKE, skip: 0 } });
  const { data: manifests = [] } = useAppManifests();
  const { data: agents } = useListAgents({ searchParams: { take: 500 } });
  const [search, setSearch] = useState("");

  if (appsQuery.isLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <CatalogListSkeleton size="md" />
      </div>
    );
  }
  if (appsQuery.isError) {
    return (
      <div className="flex items-center gap-3">
        <p className="text-destructive text-sm">Failed to load apps.</p>
        <Button variant="outline" size="sm" disabled={appsQuery.isFetching} onClick={() => void appsQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const allApps = appsQuery.data?.data ?? [];
  if (allApps.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-6">
        <div>
          <p className="font-medium">Create your first app</p>
          <p className="text-muted-foreground text-sm">
            The chat widget and the API both need an app. Make one for each site or product your agents run on.
          </p>
        </div>
        <Button onClick={() => openDialog({ component: AppFormDialog, props: {} })}>Create app</Button>
      </div>
    );
  }

  const query = search.trim().toLowerCase();
  const apps = allApps.filter((app) => !query || app.name.toLowerCase().includes(query));
  const apiKeyCounts = new Map<string, number>();
  for (const apiKey of apiKeysQuery.data?.data ?? []) {
    apiKeyCounts.set(apiKey.appId, (apiKeyCounts.get(apiKey.appId) ?? 0) + 1);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      {(allApps.length >= SEARCH_MIN_APPS || search) && (
        <div className="flex shrink-0 sm:justify-end">
          <InputSearch
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search apps…"
            className="w-full sm:w-72"
          />
        </div>
      )}
      <div className="min-h-0 flex-1">
        <CatalogList
          items={apps}
          size="md"
          containerClassName="h-full"
          emptyMessage="No apps match your search."
          renderItem={(app) => (
            <AppCard
              app={app}
              manifest={manifests.find((manifest) => manifest.key === app.appKey)}
              agentName={agents?.data.find((agent) => agent.id === app.agentId)?.name}
              apiKeyCount={apiKeysQuery.isSuccess ? (apiKeyCounts.get(app.id) ?? 0) : undefined}
            />
          )}
        />
      </div>
    </div>
  );
}

type AppCardProps = {
  app: App;
  /** Undefined while manifests load, or when the app's kind left the catalog. */
  manifest?: AppManifest;
  agentName?: string;
  /** Undefined while keys load. */
  apiKeyCount?: number;
};

/** The app's kind and agent, and its key count when it uses API keys. */
function AppCard({ app, manifest, agentName, apiKeyCount }: AppCardProps) {
  const { openDialog } = useDialog();
  const { mutateAsync: deleteApp } = useDeleteApp();
  const { copy } = useClipboard();
  const hasApiKeys = takesApiKeys(manifest);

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

  const openDetails = () => openDialog({ component: AppDialog, props: { app } });
  const openEdit = () => openDialog({ component: AppFormDialog, props: { app } });
  const openTokenGenerate = () => openDialog({ component: AppTokenDialog, props: { app } });

  return (
    <CatalogCard
      icon={<Icon name={manifest?.name ?? app.name} icon={manifest?.icon} />}
      title={app.name}
      description={manifest?.name}
      meta={
        <span className="flex flex-wrap gap-x-3">
          {app.agentId ? (
            <span>{agentName ?? "…"}</span>
          ) : (
            <span className="text-amber-700 dark:text-amber-400">No agent</span>
          )}
          {hasApiKeys && apiKeyCount !== undefined && (
            <span className={apiKeyCount ? undefined : "text-amber-700 dark:text-amber-400"}>
              {apiKeyCount ? `${apiKeyCount} API ${apiKeyCount === 1 ? "key" : "keys"}` : "No API keys"}
            </span>
          )}
        </span>
      }
      onClick={openDetails}
      headerActions={
        <>
          <IconAction tooltip="Copy app ID">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Copy ${app.name} app ID`}
              onClick={() => copy(app.id, { successTitle: "App ID copied", errorTitle: "Failed to copy app ID" })}
            >
              <Copy />
            </Button>
          </IconAction>
          <DropdownMenu>
            <IconAction tooltip="More actions">
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`More actions for ${app.name}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
            </IconAction>
            <DropdownMenuContent align="end">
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
        </>
      }
    />
  );
}
