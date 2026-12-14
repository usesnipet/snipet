import { FormInput } from "@/components/form/input";
import { FormSelect } from "@/components/form/select";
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
import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useDialog } from "@/lib/dialog";
import { useAppManifests, useCreateApp, useListAgents, useUpdateApp } from "@snipet/client";
import { createAppSchema } from "@snipet/shared";
import { useId } from "react";
import { useForm, useWatch } from "react-hook-form";

import { AppDialog } from "./dialogs";

import type { App, CreateApp } from "@snipet/shared";
import type { DialogInstanceProps } from "@/lib/dialog";
import type { RJSFSchema } from "@rjsf/utils";

type AppFormDialogProps = DialogInstanceProps<{
  /** When set, the dialog edits this app instead of creating a new one. */
  app?: App;
}>;

export function AppFormDialog({ app, close }: AppFormDialogProps) {
  const { openDialog } = useDialog();
  const isEditing = !!app;
  const formId = `app-form-${useId()}`;
  const { data: manifests = [] } = useAppManifests();
  const { data: agents } = useListAgents({ searchParams: { take: 500 } });

  const form = useForm<CreateApp>({
    resolver: zodResolver(createAppSchema),
    defaultValues: {
      name: app?.name ?? "",
      appKey: app?.appKey ?? "",
      agentId: app?.agentId ?? "",
      config: app?.config ?? {},
    },
  });

  const appKey = useWatch({ control: form.control, name: "appKey" });
  const manifest = manifests.find((candidate) => candidate.key === appKey);
  const configSchema = manifest?.connection as RJSFSchema | undefined;
  const hasConfig = Object.keys(configSchema?.properties ?? {}).length > 0;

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
    openDialog({ component: AppDialog, props: { app: created, isNew: true } });
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit app" : "Create app"}</DialogTitle>
        <DialogDescription>
          {isEditing
            ? "Change the app's agent and settings."
            : "Where people chat with one of your agents: your site, a chat platform, your own client."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit}>
            <FieldGroup>
              <FormInput name="name" label="Name" placeholder="My app" required />
              {/* The config belongs to its manifest's schema, so the kind is fixed once created. */}
              {!isEditing && (
                <FormSelect
                  name="appKey"
                  label="Type"
                  placeholder="Select a type"
                  options={manifests.map((candidate) => ({ label: candidate.name, value: candidate.key }))}
                  onValueChange={(key) => {
                    form.setValue("config", {}, { shouldDirty: true });
                    return key;
                  }}
                />
              )}
              {manifest && (
                <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
                  <Icon name={manifest.name} icon={manifest.icon} />
                  <div className="min-w-0 space-y-1">
                    <span className="text-sm font-medium leading-none">{manifest.name}</span>
                    {manifest.description && <p className="text-muted-foreground text-xs">{manifest.description}</p>}
                  </div>
                </div>
              )}
              <FormSelect
                name="agentId"
                label="Agent"
                placeholder="Select an agent"
                options={(agents?.data ?? []).map((agent) => ({ label: agent.name, value: agent.id }))}
              />
              {manifest && hasConfig && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Configuration</p>
                  <div className="rounded-lg border bg-muted/30 p-3">
                    <SchemaFormFields
                      key={`${appKey}-config`}
                      schema={configSchema!}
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
