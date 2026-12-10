import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useSearchParams } from "react-router";
import { z } from "zod";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { filledShare } from "@/features/auth/filled-share";
import { ROUTES } from "@/routes";

import { useResendVerification, useSignup } from "@snipet/client/ee";
import { signupSchema } from "@snipet/shared/ee";

import { readInvite } from "../tenant/invite-token";

/** The signup body plus a second password entry, which must match and is not sent. */
const signupFormSchema = signupSchema
  .extend({ confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });
type SignupForm = z.infer<typeof signupFormSchema>;

/** Creates an account. Opened from an invite (?invite=), the email is the invite's and needs no verification. */
export function SignupPage() {
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get("invite");
  const invite = readInvite(inviteToken);
  const signup = useSignup();
  const resend = useResendVerification();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const form = useForm<SignupForm>({
    resolver: zodResolver(signupFormSchema),
    defaultValues: {
      name: "",
      username: "",
      email: invite?.email ?? "",
      password: "",
      confirmPassword: "",
      inviteToken: inviteToken ?? undefined,
    },
  });

  const fieldValues = useWatch({
    control: form.control,
    name: ["name", "email", "username", "password", "confirmPassword"],
  });

  // Parsing with the API's schema strips the confirmation, which only the form needs.
  const onSubmit = form.handleSubmit((values) =>
    signup.mutate(signupSchema.parse(values), { onSuccess: () => setSentTo(values.email) }),
  );

  if (sentTo && invite) {
    return (
      <AuthShell title="Account created" description={`Sign in to join ${invite.tenantName}.`} hub={1}>
        <Button asChild className="h-10 w-full text-sm">
          <Link href={ROUTES.login}>Sign in</Link>
        </Button>
      </AuthShell>
    );
  }
  if (sentTo) {
    return (
      <AuthShell
        title="Check your email"
        description={`We sent a link to ${sentTo} to activate your account. It works for 24 hours.`}
        hub="waiting"
      >
        <Button asChild className="h-10 w-full text-sm">
          <Link href={ROUTES.login}>Go to sign in</Link>
        </Button>
        <Button
          variant="outline"
          className="mt-3 h-10 w-full text-sm"
          disabled={resend.isPending}
          onClick={() => resend.mutate({ login: sentTo })}
        >
          {resend.isPending && <Spinner size="sm" />}
          Send the link again
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      description={
        invite ? `You were invited to ${invite.tenantName}.` : "Then create a workspace or join one by invite."
      }
      hub={filledShare(fieldValues)}
    >
      <Form {...form}>
        <form onSubmit={onSubmit}>
          <FieldGroup>
            <FormInput name="name" label="Name" autoComplete="name" autoFocus />
            <FormInput name="email" label="Email" type="email" autoComplete="email" disabled={!!invite} />
            <FormInput name="username" label="Username" autoComplete="username" />
            <FormInput
              name="password"
              label="Password"
              description="At least 8 characters."
              type="password"
              autoComplete="new-password"
            />
            <FormInput name="confirmPassword" label="Confirm password" type="password" autoComplete="new-password" />
          </FieldGroup>
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={signup.isPending}>
            {signup.isPending && <Spinner size="sm" />}
            Create account
          </Button>
        </form>
      </Form>
      <p className="text-muted-foreground mt-6 text-sm">
        Already have an account?{" "}
        <Link href={ROUTES.login} className="text-foreground underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
