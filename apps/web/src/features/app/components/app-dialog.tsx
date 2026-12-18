import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiKeyRow } from "@/features/api-key/components/api-key-row";
import { CreateApiKeyDialog } from "@/features/api-key/components/dialogs";
import { useClipboard } from "@/hooks/use-clipboard";
import { useDialog } from "@/lib/dialog";
import { transitions } from "@/lib/motion";
import { useAppManifests, useListAgents, useListApiKey } from "@snipet/client";
import { MAX_TAKE } from "@snipet/shared";
import { Copy } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { takesApiKeys } from "../capabilities";

import { AppFormDialog } from "./dialogs";

import type { App, JsonObject } from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";
import type { DialogInstanceProps } from "@/lib/dialog";

type AppDialogProps = DialogInstanceProps<{
  app: App;
  /** Opened right after creating the app: the title says so and points to the next step. */
  isNew?: boolean;
}>;

/** A config value as text: lists joined, switches as On/Off. */
const configValueText = (value: unknown): string => {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (value === undefined || value === null || value === "") return "Not set";
  return typeof value === "object" ? JSON.stringify(value) : String(value as string | number);
};

/** The app's config fields as its manifest names them; secret ones arrive masked. */
function ConfigRows({ manifest, config }: { manifest: AppManifest; config: JsonObject }) {
  const properties = (manifest.connection.properties ?? {}) as Record<string, { title?: string }>;
  return Object.entries(properties).map(([field, property]) => (
    <div key={field} className="contents">
      <dt className="text-muted-foreground">{property.title ?? field}</dt>
      <dd className="min-w-0 break-words">{configValueText(config[field])}</dd>
    </div>
  ));
}

/** What the dialog shows, or what to do next right after creating the app. */
function descriptionOf(hasApiKeys: boolean, isNew?: boolean): string {
  if (hasApiKeys) {
    return isNew
      ? "Next, create an API key for your backend, or copy the app ID to connect your client."
      : "The app's agent, its settings, and the keys your backend uses.";
  }
  return isNew
    ? "Next, send the bot a message. It can take up to 30 seconds to connect."
    : "The app's agent and settings.";
}

/** One app at a glance: its ID, kind, agent, settings, and the API keys its backend uses, if its kind takes them. */
export function AppDialog({ app, isNew }: AppDialogProps) {
  const { openDialog } = useDialog();
  const { copy } = useClipboard();
  const apiKeysQuery = useListApiKey({ searchParams: { appId: app.id, take: MAX_TAKE, skip: 0 } });
  const apiKeys = apiKeysQuery.data?.data ?? [];
  const isEmpty = apiKeysQuery.isSuccess && apiKeys.length === 0;
  const { data: manifests } = useAppManifests();
  const { data: agents } = useListAgents({ searchParams: { take: 500 } });
  const manifest = manifests?.find((candidate) => candidate.key === app.appKey);
  const hasApiKeys = takesApiKeys(manifest);
  const agent = agents?.data.find((candidate) => candidate.id === app.agentId);

  const openEdit = () => openDialog({ component: AppFormDialog, props: { app } });
  const openCreateKey = () => openDialog({ component: CreateApiKeyDialog, props: { app } });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{isNew ? `${app.name} created` : app.name}</DialogTitle>
        <DialogDescription>{descriptionOf(hasApiKeys, isNew)}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-6">
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3 text-sm">
          <dt className="text-muted-foreground">App ID</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <code className="truncate font-mono text-xs">{app.id}</code>
            <IconAction tooltip="Copy app ID">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Copy app ID"
                onClick={() => copy(app.id, { successTitle: "App ID copied", errorTitle: "Failed to copy app ID" })}
              >
                <Copy />
              </Button>
            </IconAction>
          </dd>
          <dt className="text-muted-foreground">Type</dt>
          <dd>{manifest?.name ?? app.appKey}</dd>
          <dt className="text-muted-foreground">Agent</dt>
          <dd>
            {app.agentId ? (
              (agent?.name ?? "…")
            ) : (
              <span className="text-amber-700 dark:text-amber-400">None. Pick one so the app can answer.</span>
            )}
          </dd>
          {manifest && <ConfigRows manifest={manifest} config={app.config} />}
        </dl>

        {hasApiKeys && (
          <section className="flex flex-col gap-2" aria-labelledby="app-api-keys">
            <h3 id="app-api-keys" className="text-sm font-medium">
              API keys
            </h3>
            {apiKeysQuery.isLoading &&
              [0, 1].map((index) => <Skeleton key={index} className="h-15 w-full rounded-lg" />)}
            {apiKeysQuery.isError && (
              <div className="flex items-center gap-3 py-2">
                <p className="text-destructive text-sm">Failed to load API keys.</p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={apiKeysQuery.isFetching}
                  onClick={() => void apiKeysQuery.refetch()}
                >
                  Try again
                </Button>
              </div>
            )}
            {isEmpty && (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-6 text-center">
                <div>
                  <p className="font-medium">No API keys</p>
                  <p className="text-muted-foreground text-sm">
                    Your backend needs one to issue tokens for signed-in users.
                  </p>
                </div>
                <Button type="button" size="sm" onClick={openCreateKey}>
                  New API key
                </Button>
              </div>
            )}
            {/* Spacing lives inside each row (pt-2, offset by -mt-2) so it collapses with the row instead of jumping. */}
            <div className="-mt-2">
              <AnimatePresence initial={false}>
                {apiKeys.map((apiKey) => (
                  <motion.div
                    key={apiKey.id}
                    className="overflow-hidden"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0, transition: transitions.fast }}
                    transition={transitions.base}
                  >
                    <div className="pt-2">
                      <ApiKeyRow apiKey={apiKey} />
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>
        )}
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Close
          </Button>
        </DialogClose>
        <Button type="button" variant="outline" onClick={openEdit}>
          Edit app
        </Button>
        {hasApiKeys && !isEmpty && (
          <Button type="button" onClick={openCreateKey}>
            New API key
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
