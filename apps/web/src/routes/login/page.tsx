import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { Navigate } from "react-router";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { filledShare } from "@/features/auth/filled-share";
import { useIsAuthenticated, useLogin } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";

import { useGetSystemInfo } from "@snipet/client";
import { loginSchema } from "@snipet/shared";

import type { Login } from "@snipet/shared";

export function LoginPage() {
  const isAuthenticated = useIsAuthenticated();
  const login = useLogin();
  const info = useGetSystemInfo();
  const isMultiTenant = info.data?.multiTenant ?? false;
  const form = useForm<Login>({ resolver: zodResolver(loginSchema), defaultValues: { username: "", password: "" } });
  const fieldValues = useWatch({ control: form.control, name: ["username", "password"] });

  // Only for someone who lands here already signed in; a fresh sign-in navigates itself, with its fade.
  if (isAuthenticated && login.isIdle) return <Navigate to={ROUTES.chat} replace />;

  return (
    <AuthShell
      title="Sign in to Snipet"
      description={isMultiTenant ? undefined : "Use the account an admin created for you."}
      hub={filledShare(fieldValues)}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => login.mutate(values))}>
          <FieldGroup>
            <FormInput name="username" label="Username or email" autoComplete="username" autoFocus />
            <FormInput name="password" label="Password" type="password" autoComplete="current-password" />
          </FieldGroup>
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={login.isPending}>
            {login.isPending && <Spinner size="sm" />}
            {login.isPending ? "Signing in" : "Sign in"}
          </Button>
        </form>
      </Form>
      {isMultiTenant ? (
        <div className="mt-6 flex flex-wrap justify-between gap-x-6 gap-y-3 text-sm">
          <Link href={ROUTES.signup} className="underline underline-offset-4">
            Create an account
          </Link>
          <Link href={ROUTES.forgotPassword} className="underline underline-offset-4">
            Forgot your password?
          </Link>
        </div>
      ) : (
        <p className="text-muted-foreground mt-6 text-sm">Forgot your password? Ask an admin to reset it.</p>
      )}
    </AuthShell>
  );
}
