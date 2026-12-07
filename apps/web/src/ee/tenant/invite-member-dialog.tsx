import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm } from "react-hook-form";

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
import { RoleSelect } from "@/features/users/components/role-select";

import { useInviteMember } from "@snipet/client/ee";
import { Role } from "@snipet/shared";
import { inviteMemberSchema } from "@snipet/shared/ee";

import type { DialogInstanceProps } from "@/lib/dialog";
import type { InviteMember } from "@snipet/shared/ee";

/** Emails an invite to the workspace; it holds for 7 days. */
export function InviteMemberDialog({ close }: DialogInstanceProps<object>) {
  const formId = `invite-member-${useId()}`;
  const form = useForm<InviteMember>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: "", role: Role.User },
  });
  const { mutateAsync, isPending } = useInviteMember();

  const onSubmit = form.handleSubmit(async (values) => {
    await mutateAsync(values);
    close();
  });

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Invite to workspace</DialogTitle>
        <DialogDescription>We'll email them a link to join. It works for 7 days.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit} className="space-y-4">
            <FormInput name="email" label="Email" type="email" autoFocus />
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
          Send invite
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
