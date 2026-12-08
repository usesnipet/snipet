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
import { useGetSystemInfo, useUpdateMember } from "@snipet/client";
import { updateTenantMemberSchema } from "@snipet/shared";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { RoleSelect } from "./role-select";

import type { AssignableRole, TenantMember, UpdateTenantMember } from "@snipet/shared";
import type { DialogInstanceProps } from "@/lib/dialog";

type UpdateUserDialogProps = DialogInstanceProps<{
  member: TenantMember;
}>;

/** Update form schema: a blank password keeps the current one, so it skips the min-length check. */
const updateUserFormSchema = updateTenantMemberSchema.extend({
  password: z
    .string()
    .max(255)
    .refine((value) => value.length === 0 || value.length >= 8, "Must be at least 8 characters")
    .optional(),
});
type UpdateUserForm = z.infer<typeof updateUserFormSchema>;

export function UpdateUserDialog({ member, close }: UpdateUserDialogProps) {
  const user = member.user!;
  const formId = `update-user-${useId()}`;
  const form = useForm<UpdateUserForm>({
    resolver: zodResolver(updateUserFormSchema),
    defaultValues: {
      name: user.name,
      password: "",
      // The root's row has no edit action, so the member here never is the root.
      role: member.role as AssignableRole,
    },
  });

  const { mutateAsync, isPending } = useUpdateMember();
  // Multi-tenant, accounts are their owners': an admin changes only the role.
  const info = useGetSystemInfo();
  const rolesOnly = info.data?.multiTenant ?? false;

  const onSubmit = form.handleSubmit(async (values) => {
    const data: UpdateTenantMember = rolesOnly ? { role: values.role } : { name: values.name, role: values.role };
    if (values.password && !rolesOnly) data.password = values.password;

    await mutateAsync({ id: member.id, data });
    close();
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Edit user</DialogTitle>
        <DialogDescription>
          Update settings for <span className="font-medium text-foreground">{user.name}</span>.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit} className="space-y-4">
            {!rolesOnly && (
              <>
                <FormInput name="name" label="Name" />
                <FormInput
                  name="password"
                  label="Password"
                  type="password"
                  placeholder="Leave blank to keep current password"
                  description="Leave blank to keep the current password."
                />
              </>
            )}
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
          Save changes
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
