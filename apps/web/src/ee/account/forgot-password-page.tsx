import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { ROUTES } from "@/routes";

import { useForgotPassword } from "@snipet/client/ee";
import { forgotPasswordSchema } from "@snipet/shared/ee";

import { AuthShell } from "./auth-shell";

import type { ForgotPassword } from "@snipet/shared/ee";

/** Asks for a reset link by email. Says the same whether or not the account exists. */
export function ForgotPasswordPage() {
  const forgot = useForgotPassword();
  const form = useForm<ForgotPassword>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { login: "" } });

  if (forgot.isSuccess) {
    return (
      <AuthShell
        title="Check your email"
        description="If an account matches, we sent it a link to choose a new password. It works for 1 hour."
      >
        <Button asChild variant="outline" className="h-10 w-full">
          <Link href={ROUTES.login}>Back to sign in</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" description="We'll email you a link to choose a new one.">
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => forgot.mutate(values))}>
          <FormInput name="login" label="Username or email" autoComplete="username" autoFocus />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={forgot.isPending}>
            {forgot.isPending && <Spinner size="sm" />}
            Send link
          </Button>
        </form>
      </Form>
    </AuthShell>
  );
}
