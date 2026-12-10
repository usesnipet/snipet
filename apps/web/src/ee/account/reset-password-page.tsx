import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useSearchParams } from "react-router";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { filledShare } from "@/features/auth/filled-share";
import { ROUTES } from "@/routes";

import { ApiError } from "@snipet/client";
import { useResetPassword } from "@snipet/client/ee";
import { resetPasswordSchema } from "@snipet/shared/ee";

import type { ResetPassword } from "@snipet/shared/ee";

/** Where the reset email's link lands: sets the new password, which signs out every session. */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const reset = useResetPassword();
  const form = useForm<ResetPassword>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token: searchParams.get("token") ?? "", password: "" },
  });

  const password = useWatch({ control: form.control, name: "password" });
  // The API answers 400 to a link that expired or was already used; anything else may work on a retry.
  const isLinkDead = !searchParams.get("token") || (ApiError.is(reset.error) && reset.error.statusCode === 400);

  if (isLinkDead) {
    return (
      <AuthShell
        title="This link doesn't work"
        description="Reset links work once, for 1 hour. Ask for a new one to choose your password."
        hub="broken"
      >
        <Button asChild className="h-10 w-full text-sm">
          <Link href={ROUTES.forgotPassword}>Get a new link</Link>
        </Button>
      </AuthShell>
    );
  }
  if (reset.isSuccess) {
    return (
      <AuthShell title="Password changed" description="Sign in with your new password." hub={1}>
        <Button asChild className="h-10 w-full text-sm">
          <Link href={ROUTES.login}>Sign in</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      description="You'll be signed out everywhere."
      hub={filledShare([password])}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => reset.mutate(values))}>
          <FormInput
            name="password"
            label="New password"
            description="At least 8 characters."
            type="password"
            autoComplete="new-password"
            autoFocus
          />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={reset.isPending}>
            {reset.isPending && <Spinner size="sm" />}
            Change password
          </Button>
        </form>
      </Form>
    </AuthShell>
  );
}
