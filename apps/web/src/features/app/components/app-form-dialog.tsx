import { FormInput } from "@/components/form/input";
import { FormSelect } from "@/components/form/select";
import { SchemaFormFields } from "@/components/schema-form";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useDialog } from "@/lib/dialog";
import { useCreateApp, useListAgents, useUpdateApp } from "@snipet/client";
import { createAppSchema } from "@snipet/shared";
import { useId } from "react";
import { useForm } from "react-hook-form";

import { AppDialogHeader } from "./app-dialog-header";
import { AppDialog } from "./dialogs";

import type { App, CreateApp } from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";
import type { DialogInstanceProps } from "@/lib/dialog";
import type { RJSFSchema } from "@rjsf/utils";

type AppFormDialogProps = DialogInstanceProps<{
  /** The app's kind: it's picked in the catalog and fixed once created, since the config follows its schema. */
  manifest: AppManifest;
  /** When set, the dialog edits this app instead of creating a new one. */
  app?: App;
}>;

export function AppFormDialog({ manifest, app, close }: AppFormDialogProps) {
  const { openDialog } = useDialog();
  const isEditing = !!app;
  const formId = `app-form-${useId()}`;
  const { data: agents } = useListAgents({ searchParams: { take: 500 } });

  const form = useForm<CreateApp>({
    resolver: zodResolver(createAppSchema),
    defaultValues: {
      name: app?.name ?? manifest.name,
      appKey: manifest.key,
      agentId: app?.agentId ?? "",
      config: app?.config ?? {},
    },
  });

  const configSchema = manifest.connection as RJSFSchema;
  const hasConfig = Object.keys(configSchema.properties ?? {}).length > 0;

  const { mutateAsync: create, isPending: isCreating } = useCreateApp();
  const { mutateAsync: update, isPending: isUpdating } = useUpdateApp(app?.id ?? "");
  const isPending = isCreating || isUpdating;

  const onSubmit = form.handleSubmit(async (values) => {
    if (isEditing) {
      await update(values);
      close();
      return;
    }
    const created = await create(values);
    close();
    openDialog({ component: AppDialog, props: { app: created, manifest, isNew: true } });
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <AppDialogHeader
        manifest={manifest}
        title={isEditing ? `Edit ${app.name}` : `New ${manifest.name} app`}
        description={manifest.description || "Where people chat with one of your agents."}
      />
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit}>
            <FieldGroup>
              <FormInput name="name" label="Name" placeholder="My app" required />
              <FormSelect
                name="agentId"
                label="Agent"
                placeholder="Select an agent"
                options={(agents?.data ?? []).map((agent) => ({ label: agent.name, value: agent.id }))}
              />
              {hasConfig && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Configuration</p>
                  <div className="rounded-lg border bg-muted/30 p-3">
                    <SchemaFormFields
                      schema={configSchema}
                      defaultData={form.getValues("config")}
                      onChange={(data) => form.setValue("config", data, { shouldDirty: true })}
                    />
                  </div>
                </div>
              )}
            </FieldGroup>
          </form>
        </Form>
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={isPending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" form={formId} disabled={isPending}>
          {isPending && <Spinner size="sm" />}
          {isEditing ? "Save changes" : "Create app"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
