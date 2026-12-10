import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { filledShare } from "@/features/auth/filled-share";
import { ROUTES } from "@/routes";

import { useForgotPassword } from "@snipet/client/ee";
import { forgotPasswordSchema } from "@snipet/shared/ee";

import type { ForgotPassword } from "@snipet/shared/ee";

/** Asks for a reset link by email. Says the same whether or not the account exists. */
export function ForgotPasswordPage() {
  const forgotPassword = useForgotPassword();
  const form = useForm<ForgotPassword>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { login: "" } });
  const login = useWatch({ control: form.control, name: "login" });

  if (forgotPassword.isSuccess) {
    return (
      <AuthShell
        title="Check your email"
        description="If an account matches, we sent it a link to choose a new password. It works for 1 hour."
        hub="waiting"
      >
        <Button asChild variant="outline" className="h-10 w-full text-sm">
          <Link href={ROUTES.login}>Back to sign in</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      description="We'll email you a link to choose a new one."
      hub={filledShare([login])}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => forgotPassword.mutate(values))}>
          <FormInput name="login" label="Username or email" autoComplete="username" autoFocus />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={forgotPassword.isPending}>
            {forgotPassword.isPending && <Spinner size="sm" />}
            Send link
          </Button>
        </form>
      </Form>
      <p className="mt-6 text-sm">
        <Link href={ROUTES.login} className="underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
