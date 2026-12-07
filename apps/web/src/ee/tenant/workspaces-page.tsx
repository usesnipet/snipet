import { ArrowLeft, Plus } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { Navigate, useParams } from "react-router";

import { ConfirmPromptDialog } from "@/components/confirm-dialog";
import { SnipetLoader } from "@/components/snipet-loader";
import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AgentAvatarField } from "@/features/agent/components/agent-avatar";
import { useCurrentMember } from "@/features/auth/hooks";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useNavigate } from "@/hooks/use-navigate";
import { handleRefreshToken } from "@/lib/configure-http";
import { useDialog } from "@/lib/dialog";
import { queryClient } from "@/lib/query-client";
import { ROUTES } from "@/routes";

import { useGetSystemInfo, applyPathParams } from "@snipet/client";
import { useDeleteTenant, useLeaveTenant, useMyTenants, useSwitchTenant, useUpdateTenant } from "@snipet/client/ee";
import { Role } from "@snipet/shared";
import { updateTenantSchema } from "@snipet/shared/ee";

import { useEnterSession } from "./use-enter-session";
import { WorkspaceMark } from "./workspace-mark";

import type { Tenant, TenantMember } from "@snipet/shared";
import type { UpdateTenant } from "@snipet/shared/ee";

/** The workspaces area's frame: a way back to the app, then one left-aligned column. */
function WorkspacesShell({ back, children }: { back: { href: string; label: string }; children: React.ReactNode }) {
  const { data: systemInfo, isLoading } = useGetSystemInfo();
  if (isLoading) return <SnipetLoader className="min-h-svh" />;
  // A single-tenant install has one workspace and nothing to pick or leave.
  if (!systemInfo?.multiTenant) return <Navigate to={ROUTES.chat} replace />;

  return (
    <main className="min-h-svh px-6 py-10 sm:py-16">
      <div className="mx-auto w-full max-w-2xl">
        <Link
          href={back.href}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-sm text-sm transition-colors"
        >
          <ArrowLeft className="size-4" />
          {back.label}
        </Link>
        <div className="mt-10">{children}</div>
      </div>
    </main>
  );
}

const workspacePath = (tenantId: string) => applyPathParams(ROUTES.workspace, { tenantId });

/** Every workspace the user belongs to: open one, switch to it, or start a new one. */
export function WorkspacesPage() {
  const member = useCurrentMember();
  const { data: memberships, isLoading } = useMyTenants();
  const enterSession = useEnterSession();
  const switchTenant = useSwitchTenant();
  useDocumentTitle(() => "Workspaces · Snipet", []);

  return (
    <WorkspacesShell back={{ href: ROUTES.chat, label: "Back to chat" }}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Workspaces</h1>
          <p className="text-muted-foreground mt-2 text-[15px]">
            Each workspace has its own agents, knowledge and people.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={`${ROUTES.welcome}?new`}>
            <Plus className="size-4" />
            New workspace
          </Link>
        </Button>
      </div>

      {isLoading ? (
        <SnipetLoader className="h-40" />
      ) : (
        <ul className="divide-border border-border mt-8 divide-y rounded-xl border">
          {memberships?.map((membership) => {
            const current = membership.tenantId === member?.tenantId;
            const name = membership.tenant?.name ?? "";
            const switching = switchTenant.isPending && switchTenant.variables === membership.tenantId;
            return (
              <li key={membership.id} className="flex items-center gap-4 px-4 py-3.5">
                {membership.tenant && <WorkspaceMark tenant={membership.tenant} className="size-10" />}
                <Link href={workspacePath(membership.tenantId)} className="min-w-0 flex-1 rounded-sm">
                  <span className="block truncate font-medium hover:underline hover:underline-offset-4">{name}</span>
                  <span className="text-muted-foreground block text-sm">
                    <span className="capitalize">{membership.role}</span>
                    {current && ", you're here now"}
                  </span>
                </Link>
                {!current && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={switchTenant.isPending}
                    onClick={() => switchTenant.mutate(membership.tenantId, { onSuccess: enterSession })}
                  >
                    {switching && <Spinner size="sm" />}
                    Switch
                  </Button>
                )}
                <Button asChild variant="ghost" size="sm">
                  <Link href={workspacePath(membership.tenantId)}>Settings</Link>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </WorkspacesShell>
  );
}

/** One workspace: what the user is there, its name and picture for admins, and, kept apart at the bottom, leaving or deleting it. */
export function WorkspacePage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { data: memberships, isLoading } = useMyTenants();
  const membership = memberships?.find((m) => m.tenantId === tenantId);
  useDocumentTitle(() => `${membership?.tenant?.name ?? "Workspace"} · Snipet`, [membership?.tenant?.name]);

  if (isLoading) return <SnipetLoader className="min-h-svh" />;
  if (!membership?.tenant) return <Navigate to={ROUTES.workspaces} replace />;

  const { tenant } = membership;
  const isAdmin = membership.role === Role.Admin;

  return (
    <WorkspacesShell back={{ href: ROUTES.workspaces, label: "All workspaces" }}>
      <div className="flex items-center gap-4">
        <WorkspaceMark tenant={tenant} className="size-14 rounded-xl" />
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-semibold tracking-tight">{tenant.name}</h1>
          <p className="text-muted-foreground mt-1 text-[15px]">
            You joined as <span className="capitalize">{membership.role}</span> on{" "}
            {membership.createdAt.toLocaleDateString(undefined, { dateStyle: "long" })}.
          </p>
        </div>
      </div>

      {isAdmin && <WorkspaceProfileForm tenant={tenant} />}
      <DangerZone membership={membership} tenant={tenant} />
    </WorkspacesShell>
  );
}

/** Name and picture; the picture goes as the agents' avatar does, a small data URL. */
function WorkspaceProfileForm({ tenant }: { tenant: Tenant }) {
  const updateTenant = useUpdateTenant();
  const form = useForm<UpdateTenant>({
    resolver: zodResolver(updateTenantSchema),
    values: { name: tenant.name, avatar: tenant.avatar },
  });

  const watchedName = useWatch({ control: form.control, name: "name" });

  const onSubmit = form.handleSubmit((values) => updateTenant.mutate({ id: tenant.id, data: values }));

  return (
    <section aria-labelledby="workspace-profile" className="mt-12">
      <h2 id="workspace-profile" className="text-lg font-semibold">
        Profile
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">How the workspace shows up for everyone in it.</p>
      <Form {...form}>
        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-6 sm:flex-row sm:items-start">
          <AgentAvatarField name="avatar" label="Picture" previewName={watchedName} />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <FormInput name="name" label="Name" autoComplete="off" />
            <div>
              <Button type="submit" disabled={updateTenant.isPending || !form.formState.isDirty}>
                {updateTenant.isPending && <Spinner size="sm" />}
                Save changes
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </section>
  );
}

/**
 * Leaving and deleting, set apart from everything else and confirmed by typing the workspace's
 * name, so neither can happen from a stray click in a menu. Deleting is for admins only.
 */
function DangerZone({ membership, tenant }: { membership: TenantMember; tenant: Tenant }) {
  const member = useCurrentMember();
  const myTenants = useMyTenants();
  const leaveTenant = useLeaveTenant();
  const deleteTenant = useDeleteTenant();
  const { openDialog } = useDialog();
  const navigate = useNavigate();
  const isAdmin = membership.role === Role.Admin;

  /** Once the user is out of the workspace, by leaving or deleting it. */
  const exitWorkspace = async () => {
    if (membership.tenantId === member?.tenantId) {
      // The session's tenant is gone: a refresh signs in to the next one, or to none, which leads to onboarding.
      await handleRefreshToken();
      queryClient.clear();
      navigate(ROUTES.chat, { replace: true });
      return;
    }
    await myTenants.refetch();
    navigate(ROUTES.workspaces, { replace: true });
  };

  const openLeave = () =>
    openDialog({
      component: ConfirmPromptDialog,
      props: {
        title: `Leave ${tenant.name}?`,
        description:
          "You'll lose access to its agents and chats right away. Only an invite from a member can bring you back.",
        confirmationText: tenant.name,
        confirmLabel: "Leave workspace",
        destructive: true,
        onConfirm: async () => {
          await leaveTenant.mutateAsync(tenant.id);
          await exitWorkspace();
        },
      },
    });

  const openDelete = () =>
    openDialog({
      component: ConfirmPromptDialog,
      props: {
        title: `Delete ${tenant.name}?`,
        description:
          "Its agents, chats, knowledge, connections, apps and usage are deleted for every member. This can't be undone.",
        confirmationText: tenant.name,
        confirmLabel: "Delete workspace",
        destructive: true,
        onConfirm: async () => {
          await deleteTenant.mutateAsync(tenant.id);
          await exitWorkspace();
        },
      },
    });

  return (
    <section aria-labelledby="danger-zone" className="border-destructive/40 mt-16 rounded-xl border">
      <h2 id="danger-zone" className="text-destructive border-destructive/40 border-b px-5 py-3 text-sm font-semibold">
        Danger zone
      </h2>
      <div className="divide-destructive/20 divide-y">
        <DangerAction
          title="Leave this workspace"
          description={`Your account stays; only your access to ${tenant.name} ends.${
            isAdmin ? " If you're its only admin, make someone else admin on the Users page first." : ""
          }`}
          actionLabel="Leave workspace"
          onAction={openLeave}
        />
        {isAdmin && (
          <DangerAction
            title="Delete this workspace"
            description="Removes it and everything in it, for every member."
            actionLabel="Delete workspace"
            onAction={openDelete}
          />
        )}
      </div>
    </section>
  );
}

/** One row of the danger zone: what happens on the left, the button that does it on the right. */
function DangerAction(props: { title: string; description: string; actionLabel: string; onAction: () => void }) {
  return (
    <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-md">
        <p className="font-medium">{props.title}</p>
        <p className="text-muted-foreground mt-1 text-sm text-pretty">{props.description}</p>
      </div>
      <Button variant="destructive" className="shrink-0" onClick={props.onAction}>
        {props.actionLabel}
      </Button>
    </div>
  );
}
