import { FormInput } from "@/components/form/input";
import { FormSelect } from "@/components/form/select";
import { FormTextarea } from "@/components/form/textarea";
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
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm, useFormContext } from "react-hook-form";

import {
  useCreateKnowledgeBase,
  useListLlmConnections,
  useLlmConnectionModels,
  useUpdateKnowledgeBase,
} from "@snipet/client";
import { createKnowledgeBaseSchema, updateKnowledgeBaseSchema } from "@snipet/shared";
import { LLMCapability } from "@snipet/shared/core";

import type { DialogInstanceProps } from "@/lib/dialog";
import type { CreateKnowledgeBase, KnowledgeBase } from "@snipet/shared";

type KnowledgeBaseFormDialogProps = DialogInstanceProps<{
  /** Editing: only the name and description change, the model is fixed once documents are indexed with it. */
  knowledgeBase?: KnowledgeBase;
  /** Dialogs render outside the router, so the opener navigates to the new base. */
  onCreated?: (knowledgeBase: KnowledgeBase) => void;
}>;

const DEFAULT_VALUES: CreateKnowledgeBase = { name: "", description: "", llmConnectionId: "", embeddingModel: "" };

export function KnowledgeBaseFormDialog({ knowledgeBase, onCreated, close }: KnowledgeBaseFormDialogProps) {
  const isEditing = !!knowledgeBase;
  const formId = `knowledge-base-${useId()}`;
  const form = useForm<CreateKnowledgeBase>({
    // Editing validates only the fields it shows; the model fields stay at their defaults, unsent.
    resolver: zodResolver(
      (isEditing ? updateKnowledgeBaseSchema : createKnowledgeBaseSchema) as typeof createKnowledgeBaseSchema,
    ),
    defaultValues: knowledgeBase
      ? { name: knowledgeBase.name, description: knowledgeBase.description }
      : DEFAULT_VALUES,
  });
  const { mutateAsync: create, isPending: isCreating } = useCreateKnowledgeBase();
  const { mutateAsync: update, isPending: isUpdating } = useUpdateKnowledgeBase();
  const isPending = isCreating || isUpdating;

  const onSubmit = form.handleSubmit(async (values) => {
    if (knowledgeBase) {
      await update({ id: knowledgeBase.id, data: { name: values.name, description: values.description } });
      close();
      return;
    }
    const created = await create(values);
    close();
    onCreated?.(created);
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit knowledge base" : "New knowledge base"}</DialogTitle>
        <DialogDescription>
          {isEditing
            ? "Rename it or change what it's about. The embedding model can't change after creation."
            : "A collection of documents your agents can search. Add files or connect sources after creating it."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit}>
            <FieldGroup>
              <FormInput name="name" label="Name" placeholder="e.g. Product docs" required />
              <FormTextarea
                name="description"
                label="Description"
                placeholder="What's in it and when an agent should search it"
                rows={3}
              />
              {!isEditing && <EmbeddingFields />}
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
          {isEditing ? "Save changes" : "Create knowledge base"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/**
 * The connection and model that turn documents into vectors. Only the
 * connection's embedding models are offered; a connection that doesn't tag
 * them gets a text field instead.
 */
function EmbeddingFields() {
  const form = useFormContext<CreateKnowledgeBase>();
  const connections = useListLlmConnections();
  const connectionId = form.watch("llmConnectionId");
  const models = useLlmConnectionModels(connectionId);
  const embeddingModels = (models.data ?? []).filter((model) => model.capabilities.includes(LLMCapability.EMBEDDING));
  const hasModelList = !connectionId || models.isLoading || embeddingModels.length > 0;

  return (
    <>
      <FormSelect
        name="llmConnectionId"
        label="Connection"
        placeholder="Select an LLM connection"
        options={(connections.data?.data ?? [])
          .filter((connection) => connection.enabled)
          .map((connection) => ({ label: connection.name, value: connection.id }))}
        onValueChange={() => {
          form.setValue("embeddingModel", "");
          return undefined;
        }}
      />
      {hasModelList ? (
        <FormSelect
          key={connectionId}
          name="embeddingModel"
          label="Embedding model"
          placeholder={connectionId ? "Select a model" : "Select a connection first"}
          disabled={!connectionId || models.isLoading}
          options={embeddingModels.map((model) => ({ label: model.name || model.key, value: model.key }))}
        />
      ) : (
        <FormInput
          name="embeddingModel"
          label="Embedding model"
          placeholder="e.g. text-embedding-3-small"
          description="This connection lists no embedding models; type the model's id."
        />
      )}
      <FormField
        control={form.control}
        name="embeddingDimensions"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Dimensions</FormLabel>
            <FormControl>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="Model default"
                value={field.value ?? ""}
                onChange={(event) => field.onChange(event.target.value === "" ? undefined : Number(event.target.value))}
              />
            </FormControl>
            <FormDescription>
              Leave empty unless the model supports smaller vectors, like OpenAI&apos;s text-embedding-3. Smaller
              vectors use less memory and search a little less precisely.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
}
