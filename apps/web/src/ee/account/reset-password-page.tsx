import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useSearchParams } from "react-router";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { ROUTES } from "@/routes";

import { useResetPassword } from "@snipet/client/ee";
import { resetPasswordSchema } from "@snipet/shared/ee";

import { AuthShell } from "./auth-shell";

import type { ResetPassword } from "@snipet/shared/ee";

/** Where the reset email's link lands: sets the new password, which signs out every session. */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const reset = useResetPassword();
  const form = useForm<ResetPassword>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token: searchParams.get("token") ?? "", password: "" },
  });

  if (reset.isSuccess) {
    return (
      <AuthShell title="Password changed" description="Sign in with your new password.">
        <Button asChild className="h-10 w-full">
          <Link href={ROUTES.login}>Sign in</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" description="You'll be signed out everywhere else.">
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => reset.mutate(values))}>
          <FormInput name="password" label="New password" type="password" autoComplete="new-password" autoFocus />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={reset.isPending}>
            {reset.isPending && <Spinner size="sm" />}
            Change password
          </Button>
        </form>
      </Form>
    </AuthShell>
  );
}
