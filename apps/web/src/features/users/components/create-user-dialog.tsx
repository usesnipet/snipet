import { FormInput } from "@/components/form/input";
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
import { Form } from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { createTenantMemberSchema, Role } from "@snipet/shared";

import { useCreateMember } from "@snipet/client";

import { RoleSelect } from "./role-select";

import type { CreateTenantMember, TenantMember } from "@snipet/shared";
import type { DialogInstanceProps } from "@/lib/dialog";

type CreateUserDialogProps = DialogInstanceProps<{
  onCreated?: (member: TenantMember) => void;
}>;

/** Form schema: the email input sends "" when left blank, which means no email; the password is typed twice. */
const createUserFormSchema = createTenantMemberSchema
  .extend({
    email: z.union([z.literal(""), z.email().max(255)]).optional(),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });
type CreateUserForm = z.infer<typeof createUserFormSchema>;

const defaultValues: CreateUserForm = {
  username: "",
  email: "",
  name: "",
  password: "",
  confirmPassword: "",
  role: Role.User,
};

export function CreateUserDialog({ onCreated, close }: CreateUserDialogProps) {
  const formId = `create-user-${useId()}`;
  const form = useForm<CreateUserForm>({
    resolver: zodResolver(createUserFormSchema),
    defaultValues,
  });

  const { mutateAsync, isPending } = useCreateMember();

  const onSubmit = form.handleSubmit(async (values) => {
    // Parsing with the API's schema strips the confirmation, which only the form needs.
    const data: CreateTenantMember = createTenantMemberSchema.parse({ ...values, email: values.email || undefined });
    const result = await mutateAsync({ data });
    form.reset();
    onCreated?.(result);
    close();
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>New user</DialogTitle>
        <DialogDescription>
          Create a login for a teammate — they can sign in with this username and password.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit} className="space-y-4">
            <FormInput name="username" label="Username" />
            <FormInput name="email" label="Email" type="email" description="Optional. Also accepted to sign in." />
            <FormInput name="name" label="Name" />
            <FormInput name="password" label="Password" type="password" autoComplete="new-password" />
            <FormInput name="confirmPassword" label="Confirm password" type="password" autoComplete="new-password" />
            <RoleSelect name="role" />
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
          Create user
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
