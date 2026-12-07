import { Check, LogOut, Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";

import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useCurrentMember } from "@/features/auth/hooks";
import { Link } from "@/components/ui/link";
import { useNavigate } from "@/hooks/use-navigate";
import { useDialog } from "@/lib/dialog";
import { handleRefreshToken } from "@/lib/configure-http";
import { queryClient } from "@/lib/query-client";
import { ROUTES } from "@/routes";

import { useLeaveTenant, useMyTenants, useSwitchTenant } from "@snipet/client/ee";

import { useEnterSession } from "./use-enter-session";

/** The user menu's workspaces: switch to another, start a new one, or leave the current one. */
export function TenantMenuItems() {
  const member = useCurrentMember();
  const { data: memberships = [] } = useMyTenants();
  const enterSession = useEnterSession();
  const switchTenant = useSwitchTenant();
  const leaveTenant = useLeaveTenant();
  const { openDialog } = useDialog();
  const navigate = useNavigate();

  /** After leaving, a refresh signs in to the next workspace, or to none, which leads to onboarding. */
  const openLeave = () => {
    if (!member?.tenant) return;
    openDialog({
      component: ConfirmDialog,
      props: {
        title: `Leave ${member.tenant.name}?`,
        description: "You'll lose access to it until someone invites you again. Your account stays.",
        confirmLabel: "Leave",
        onConfirm: () =>
          leaveTenant.mutateAsync(member.tenantId).then(async () => {
            await handleRefreshToken();
            queryClient.clear();
            navigate(ROUTES.chat, { replace: true });
          }),
      },
    });
  };

  return (
    <>
      <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Workspaces</DropdownMenuLabel>
      {memberships.map((membership) => (
        <DropdownMenuItem
          key={membership.id}
          disabled={switchTenant.isPending}
          onSelect={() =>
            membership.tenantId !== member?.tenantId &&
            switchTenant.mutate(membership.tenantId, { onSuccess: enterSession })
          }
        >
          <span className="flex-1 truncate">{membership.tenant?.name}</span>
          {membership.tenantId === member?.tenantId && <Check />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem asChild>
        <Link href={`${ROUTES.welcome}?new`}>
          <Plus />
          New workspace
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={openLeave}>
        <LogOut />
        Leave workspace
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}
