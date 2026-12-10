import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useSearchParams } from "react-router";

import { FormInput } from "@/components/form/input";
import { SnipetLoader } from "@/components/snipet-loader";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ROUTES } from "@/routes";

import { useResendVerification, useVerifyEmail } from "@snipet/client/ee";
import { resendVerificationSchema } from "@snipet/shared/ee";

import type { ResendVerification } from "@snipet/shared/ee";

/** Where the verification email's link lands: verifies, then offers to sign in. */
export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { mutate, isSuccess, isError } = useVerifyEmail();

  useEffect(() => mutate({ token }), [mutate, token]);

  if (isError) return <DeadLink />;
  if (!isSuccess) return <SnipetLoader className="min-h-svh" />;
  return (
    <AuthShell title="Email verified" description="You can sign in with it now." hub={1}>
      <Button asChild className="h-10 w-full text-sm">
        <Link href={ROUTES.login}>Sign in</Link>
      </Button>
    </AuthShell>
  );
}

/** The link failed: asks who it was for and emails another. Says the same whether or not the account exists. */
function DeadLink() {
  const resend = useResendVerification();
  const form = useForm<ResendVerification>({
    resolver: zodResolver(resendVerificationSchema),
    defaultValues: { login: "" },
  });
  const login = useWatch({ control: form.control, name: "login" });

  if (resend.isSuccess) {
    return (
      <AuthShell
        title="Check your email"
        description={`If ${login} still needs verifying, we sent it a new link. It works for 24 hours.`}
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
      title="This link doesn't work"
      description="It may have expired. Get a new one to activate your account. If you were changing your email, sign in and change it again."
      hub="broken"
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => resend.mutate(values))}>
          <FormInput name="login" label="Username or email" autoComplete="username" />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={resend.isPending}>
            {resend.isPending && <Spinner size="sm" />}
            Send a new link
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
