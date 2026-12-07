import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Navigate, useSearchParams } from "react-router";

import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentMember, useCurrentUser, useLogout } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";

import { tenancyService } from "@snipet/client/ee";
import { createTenantSchema } from "@snipet/shared/ee";

import { AuthShell } from "./auth-shell";
import { useEnterSession } from "./use-enter-session";

import type { CreateTenant } from "@snipet/shared/ee";

/** Onboarding, for a user in no tenant yet: create one, or wait for an invite. With ?new, another tenant for a member. */
export function WelcomePage() {
  const user = useCurrentUser();
  const member = useCurrentMember();
  const [searchParams] = useSearchParams();
  const logout = useLogout();
  const enterSession = useEnterSession();
  const create = useMutation({
    mutationFn: tenancyService.create,
    onSuccess: enterSession,
    meta: { errorMessage: "Failed to create the workspace" },
  });
  const form = useForm<CreateTenant>({ resolver: zodResolver(createTenantSchema), defaultValues: { name: "" } });

  if (member && !searchParams.has("new")) return <Navigate to={ROUTES.chat} replace />;

  return (
    <AuthShell
      title={`Welcome, ${user?.name ?? ""}`}
      description="Create a workspace for your team. To join an existing one, open the invite a member sent you."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          <FormInput name="name" label="Workspace name" autoFocus />
          <Button type="submit" className="mt-6 h-10 w-full text-sm" disabled={create.isPending}>
            {create.isPending && <Spinner size="sm" />}
            Create workspace
          </Button>
        </form>
      </Form>
      <Button variant="ghost" className="mt-3 h-10 w-full" onClick={() => logout.mutate()}>
        Sign out
      </Button>
    </AuthShell>
  );
}
