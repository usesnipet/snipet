import { FormInput } from "@/components/form/input";
import { FormSwitch } from "@/components/form/switch";
import { Icon } from "@/components/icon";
import { SchemaFormFields } from "@/components/schema-form";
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
import { FieldGroup } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";

import { useCreateKnowledgeSource, useKnowledgeSourceManifests, useUpdateKnowledgeSource } from "@snipet/client";
import { createKnowledgeSourceSchema } from "@snipet/shared";

import { UPLOAD_DRIVER } from "../lib/status";

import type { DialogInstanceProps } from "@/lib/dialog";
import type { RJSFSchema } from "@rjsf/utils";
import type { CreateKnowledgeSource, KnowledgeSource } from "@snipet/shared";
import type { KnowledgeSourceManifest } from "@snipet/shared/core";

type SourceFormDialogProps = DialogInstanceProps<{
  knowledgeBaseId: string;
  /** Editing: the driver stays, since the documents were listed by it. */
  source?: KnowledgeSource;
}>;

/** Connects a new source (pick where from, then fill its settings) or edits one. */
export function SourceFormDialog({ knowledgeBaseId, source, close }: SourceFormDialogProps) {
  const manifests = useKnowledgeSourceManifests();
  const [pickedKey, setPickedKey] = useState(source?.driver);
  const manifest = manifests.data?.find((m) => m.key === pickedKey);

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
      {manifest ? (
        <SourceForm
          knowledgeBaseId={knowledgeBaseId}
          source={source}
          manifest={manifest}
          onBack={source ? undefined : () => setPickedKey(undefined)}
          close={close}
        />
      ) : (
        <>
          <DialogHeader>
            <DialogTitle>Connect a source</DialogTitle>
            <DialogDescription>
              Documents are kept in sync with it: new and changed files are indexed, removed ones leave the base.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <ul className="space-y-2">
              {manifests.isLoading
                ? Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-16" />)
                : manifests.data
                    ?.filter((m) => m.key !== UPLOAD_DRIVER)
                    .map((m) => (
                      <li key={m.key}>
                        <button
                          type="button"
                          onClick={() => setPickedKey(m.key)}
                          className="hover:border-primary/40 focus-visible:border-ring focus-visible:ring-ring flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-1"
                        >
                          <Icon name={m.name} icon={m.icon} />
                          <span className="min-w-0 space-y-0.5">
                            <span className="block text-sm font-medium">{m.name}</span>
                            <span className="text-muted-foreground line-clamp-2 block text-xs">{m.description}</span>
                          </span>
                        </button>
                      </li>
                    ))}
            </ul>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
          </DialogFooter>
        </>
      )}
    </DialogContent>
  );
}

type SourceFormProps = {
  knowledgeBaseId: string;
  source?: KnowledgeSource;
  manifest: KnowledgeSourceManifest;
  /** Back to the list of drivers; only while creating. */
  onBack?: () => void;
  close: () => void;
};

function SourceForm({ knowledgeBaseId, source, manifest, onBack, close }: SourceFormProps) {
  const formId = `knowledge-source-${useId()}`;
  const form = useForm<CreateKnowledgeSource>({
    resolver: zodResolver(createKnowledgeSourceSchema),
    defaultValues: source
      ? { knowledgeBaseId, name: source.name, driver: source.driver, config: source.config, enabled: source.enabled }
      : { knowledgeBaseId, name: manifest.name, driver: manifest.key, config: {}, enabled: true },
  });
  const { mutateAsync: create, isPending: isCreating } = useCreateKnowledgeSource();
  const { mutateAsync: update, isPending: isUpdating } = useUpdateKnowledgeSource();
  const isPending = isCreating || isUpdating;
  const configSchema = manifest.connection as RJSFSchema;

  const onSubmit = form.handleSubmit(async ({ name, config, enabled, ...values }) => {
    if (source) await update({ id: source.id, data: { name, config, enabled } });
    else await create({ ...values, name, config, enabled });
    close();
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5">
          <Icon name={manifest.name} icon={manifest.icon} className="size-6" />
          {source ? `Edit ${source.name}` : `Connect ${manifest.name}`}
        </DialogTitle>
        <DialogDescription>
          {source
            ? "Saving checks the connection and syncs right away."
            : "It syncs as soon as it's saved, then every 15 minutes."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit}>
            <FieldGroup>
              <FormInput name="name" label="Name" description="How this source shows up in the base." required />
              <div className="rounded-lg border bg-muted/30 p-3">
                <SchemaFormFields
                  key={manifest.key}
                  schema={configSchema}
                  defaultData={form.getValues("config")}
                  onChange={(data) => form.setValue("config", data, { shouldDirty: true })}
                />
              </div>
              <FormSwitch
                name="enabled"
                label="Sync automatically"
                description="Every 15 minutes. You can still sync by hand when it's off."
              />
            </FieldGroup>
          </form>
        </Form>
      </DialogBody>
      <DialogFooter>
        {onBack ? (
          <Button type="button" variant="ghost" className="mr-auto" onClick={onBack} disabled={isPending}>
            Back
          </Button>
        ) : null}
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={isPending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" form={formId} disabled={isPending}>
          {isPending && <Spinner size="sm" />}
          {source ? "Save changes" : "Connect source"}
        </Button>
      </DialogFooter>
    </>
  );
}
