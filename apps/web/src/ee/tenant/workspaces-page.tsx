import { ArrowLeft, ChevronRight, Plus, Settings } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { Navigate, useParams } from "react-router";

import { ConfirmPromptDialog } from "@/components/confirm-dialog";
import { SnipetLoader } from "@/components/snipet-loader";
import { FormInput } from "@/components/form/input";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Link } from "@/components/ui/link";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { AgentAvatarField } from "@/features/agent/components/agent-avatar";
import { useCurrentMember } from "@/features/auth/hooks";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useNavigate } from "@/hooks/use-navigate";
import { handleRefreshToken } from "@/lib/configure-http";
import { useDialog } from "@/lib/dialog";
import { queryClient } from "@/lib/query-client";
import { ROUTES } from "@/routes";

import { useGetQuota, useGetSystemInfo, applyPathParams } from "@snipet/client";
import { useDeleteTenant, useLeaveTenant, useMyTenants, useSwitchTenant, useUpdateTenant } from "@snipet/client/ee";
import { hasRole, Plan, QUOTA_RESOURCES, Role } from "@snipet/shared";
import { updateTenantSchema } from "@snipet/shared/ee";

import { ReceivedInvites } from "./received-invites";
import { useEnterSession } from "./use-enter-session";
import { WorkspaceMark } from "./workspace-mark";

import type { QuotaResource, Tenant, TenantMember } from "@snipet/shared";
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

/** Every workspace the user belongs to, and the ones that invited them: open one, join one, or start a new one. */
export function WorkspacesPage() {
  const { data: memberships, isLoading } = useMyTenants();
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

      <ReceivedInvites className="mt-8" />

      {isLoading ? (
        <SnipetLoader className="h-40" />
      ) : (
        <ul className="divide-border border-border mt-8 divide-y overflow-hidden rounded-xl border">
          {memberships?.map((membership) => (
            <WorkspaceRow key={membership.id} membership={membership} />
          ))}
        </ul>
      )}
    </WorkspacesShell>
  );
}

/**
 * One workspace: the whole row opens it in the chat, switching to it first if needed.
 * Admins and the root get its settings; members, who have nothing to change there, a way to leave.
 */
function WorkspaceRow({ membership }: { membership: TenantMember }) {
  const member = useCurrentMember();
  const enterSession = useEnterSession();
  const switchTenant = useSwitchTenant();
  const navigate = useNavigate();
  const openLeave = useOpenLeave(membership);
  const current = membership.tenantId === member?.tenantId;
  const isAdmin = hasRole(membership.role, Role.Admin);
  const name = membership.tenant?.name ?? "";

  const open = () => {
    if (current) navigate(ROUTES.chat);
    else switchTenant.mutate(membership.tenantId, { onSuccess: enterSession });
  };

  return (
    <li className="hover:bg-muted/50 has-[button[data-row]:focus-visible]:bg-muted/50 relative flex items-center gap-4 px-4 py-3.5 transition-colors">
      {membership.tenant && <WorkspaceMark tenant={membership.tenant} className="size-10" />}
      <div className="min-w-0 flex-1">
        {/* Stretched over the row, so a click anywhere opens it; the actions sit above it. */}
        <button
          type="button"
          data-row
          disabled={switchTenant.isPending}
          onClick={open}
          aria-label={current ? `Open ${name}` : `Switch to ${name}`}
          className="block max-w-full truncate text-left font-medium outline-none after:absolute after:inset-0 disabled:cursor-wait"
        >
          {name}
        </button>
        <span className="text-muted-foreground block text-sm">
          <span className="capitalize">{membership.role}</span>
          {current && ", you're here now"}
        </span>
      </div>
      <div className="relative flex items-center gap-1">
        {isAdmin ? (
          <Button asChild variant="ghost" size="icon-sm" aria-label={`${name} settings`}>
            <Link href={workspacePath(membership.tenantId)}>
              <Settings />
            </Link>
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={openLeave}>
            Leave
          </Button>
        )}
      </div>
      {switchTenant.isPending ? (
        <Spinner size="sm" className="text-muted-foreground" />
      ) : (
        <ChevronRight className="text-muted-foreground size-4" aria-hidden />
      )}
    </li>
  );
}

/** One workspace: what the user is there, its name and picture for admins, and, kept apart at the bottom, leaving or deleting it. */
export function WorkspacePage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const member = useCurrentMember();
  const { data: memberships, isLoading } = useMyTenants();
  const membership = memberships?.find((m) => m.tenantId === tenantId);
  useDocumentTitle(() => `${membership?.tenant?.name ?? "Workspace"} · Snipet`, [membership?.tenant?.name]);

  if (isLoading) return <SnipetLoader className="min-h-svh" />;
  // Settings are for admins and the root; members leave from the list.
  if (!membership?.tenant || !hasRole(membership.role, Role.Admin)) return <Navigate to={ROUTES.workspaces} replace />;

  const { tenant } = membership;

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

      <WorkspaceProfileForm tenant={tenant} />
      <PlanSection isCurrent={tenant.id === member?.tenantId} />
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

const PLAN_NAMES: Record<Plan, string> = { [Plan.SelfHost]: "Self-host", [Plan.Free]: "Free", [Plan.Pro]: "Pro" };

const RESOURCE_NAMES: Record<QuotaResource, string> = {
  members: "Members and pending invites",
  agents: "Agents",
  apps: "Apps",
  llmConnections: "LLM connections",
  pluginConnections: "Plugin connections",
  apiKeys: "API keys",
  knowledgeBases: "Knowledge bases",
  knowledgeSources: "Knowledge sources",
  knowledgeDocuments: "Knowledge documents",
  runsPerMonth: "Runs this month",
};

/** The plan and how much of each limit is used; the quota route answers for the session's workspace only. */
function PlanSection({ isCurrent }: { isCurrent: boolean }) {
  const { data: quota, isLoading } = useGetQuota(isCurrent);

  return (
    <section aria-labelledby="workspace-plan" className="mt-12">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="workspace-plan" className="text-lg font-semibold">
          Plan
        </h2>
        {quota && <span className="text-sm font-medium">{PLAN_NAMES[quota.plan]}</span>}
      </div>
      {!isCurrent ? (
        <p className="text-muted-foreground mt-1 text-sm">Switch to this workspace to see its plan and usage.</p>
      ) : isLoading || !quota ? (
        <SnipetLoader className="h-24" />
      ) : (
        <>
          <p className="text-muted-foreground mt-1 text-sm">
            Files up to {quota.limits.fileSizeMb ?? "the server's limit in"} MB. Sources sync every{" "}
            {quota.limits.resyncHours} hours
            {quota.limits.manualSyncMinutes > 0 && `, and by hand once every ${quota.limits.manualSyncMinutes} minutes`}
            .
          </p>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {QUOTA_RESOURCES.map((resource) => (
              <UsageRow
                key={resource}
                label={RESOURCE_NAMES[resource]}
                used={quota.usage[resource]}
                limit={quota.limits.counts[resource]}
              />
            ))}
            {quota.limits.managedCreditsUsd !== null && (
              <UsageRow
                label="Included AI credits (USD)"
                used={Math.round(quota.managedSpentUsd * 100) / 100}
                limit={quota.limits.managedCreditsUsd}
              />
            )}
          </ul>
        </>
      )}
    </section>
  );
}

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const isFull = limit !== null && used >= limit;
  return (
    <li>
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className={isFull ? "text-destructive font-medium" : "text-muted-foreground"}>
          {used.toLocaleString()} / {limit === null ? "unlimited" : limit.toLocaleString()}
        </span>
      </div>
      {limit !== null && <Progress value={Math.min(100, (used / limit) * 100)} className="mt-1.5 h-1.5" />}
    </li>
  );
}

/** Once the user is out of a workspace, by leaving or deleting it: out of the session's, they start over in the next one. */
function useExitWorkspace() {
  const member = useCurrentMember();
  const myTenants = useMyTenants();
  const navigate = useNavigate();

  return async (tenantId: string) => {
    if (tenantId === member?.tenantId) {
      // The session's tenant is gone: a refresh signs in to the next one, or to none, which leads to onboarding.
      await handleRefreshToken();
      queryClient.clear();
      navigate(ROUTES.chat, { replace: true });
      return;
    }
    await myTenants.refetch();
    navigate(ROUTES.workspaces, { replace: true });
  };
}

/** Opens the confirmation to leave the workspace, typed out so a stray click can't do it. */
function useOpenLeave(membership: TenantMember) {
  const leaveTenant = useLeaveTenant();
  const exitWorkspace = useExitWorkspace();
  const { openDialog } = useDialog();
  const name = membership.tenant?.name ?? "";

  return () =>
    openDialog({
      component: ConfirmPromptDialog,
      props: {
        title: `Leave ${name}?`,
        description:
          "You'll lose access to its agents and chats right away. Only an invite from a member can bring you back.",
        confirmationText: name,
        confirmLabel: "Leave workspace",
        destructive: true,
        onConfirm: async () => {
          await leaveTenant.mutateAsync(membership.tenantId);
          await exitWorkspace(membership.tenantId);
        },
      },
    });
}

/**
 * Leaving and deleting, set apart from everything else and confirmed by typing the workspace's
 * name, so neither can happen from a stray click in a menu. Only admins and the root reach this
 * page; only the root deletes.
 */
function DangerZone({ membership, tenant }: { membership: TenantMember; tenant: Tenant }) {
  const deleteTenant = useDeleteTenant();
  const exitWorkspace = useExitWorkspace();
  const openLeave = useOpenLeave(membership);
  const { openDialog } = useDialog();
  const isRoot = membership.role === Role.Root;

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
          await exitWorkspace(tenant.id);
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
          description={
            isRoot
              ? `You own ${tenant.name}: make an admin its root on the Users page first, and you can leave as an admin.`
              : `Your account stays; only your access to ${tenant.name} ends.`
          }
          actionLabel="Leave workspace"
          disabled={isRoot}
          onAction={openLeave}
        />
        {isRoot && (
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
function DangerAction(props: {
  title: string;
  description: string;
  actionLabel: string;
  disabled?: boolean;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-md">
        <p className="font-medium">{props.title}</p>
        <p className="text-muted-foreground mt-1 text-sm text-pretty">{props.description}</p>
      </div>
      <Button variant="destructive" className="shrink-0" disabled={props.disabled} onClick={props.onAction}>
        {props.actionLabel}
      </Button>
    </div>
  );
}
