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

import { useChangeEmail } from "@snipet/client/ee";
import { changeEmailSchema } from "@snipet/shared/ee";

import type { DialogInstanceProps } from "@/lib/dialog";
import type { ChangeEmail } from "@snipet/shared/ee";

/** Asks for the new address and the password; the change applies once the new address confirms it. */
export function ChangeEmailDialog({ close }: DialogInstanceProps<object>) {
  const formId = `change-email-${useId()}`;
  const form = useForm<ChangeEmail>({
    resolver: zodResolver(changeEmailSchema),
    defaultValues: { email: "", currentPassword: "" },
  });
  const { mutate, isPending } = useChangeEmail();

  const onSubmit = form.handleSubmit((values) => mutate(values, { onSuccess: close }));

  return (
    <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Change email</DialogTitle>
        <DialogDescription>
          We'll send a link to the new address. Until you open it, the current one stays.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Form {...form}>
          <form id={formId} onSubmit={onSubmit} className="space-y-4">
            <FormInput name="email" label="New email" type="email" autoFocus />
            <FormInput
              name="currentPassword"
              label="Current password"
              type="password"
              autoComplete="current-password"
            />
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
          Send link
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
