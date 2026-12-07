import { useMutation } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";

import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useCurrentMember } from "@/features/auth/hooks";
import { Link } from "@/components/ui/link";
import { ROUTES } from "@/routes";

import { tenancyService, useMyTenants } from "@snipet/client/ee";

import { useEnterSession } from "./use-enter-session";

/** The user menu's workspaces: switch to another, or start a new one. */
export function TenantMenuItems() {
  const member = useCurrentMember();
  const { data: memberships = [] } = useMyTenants();
  const enterSession = useEnterSession();
  const switchTenant = useMutation({
    mutationFn: tenancyService.switch,
    onSuccess: enterSession,
    meta: { errorMessage: "Couldn't switch workspace" },
  });

  return (
    <>
      <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Workspaces</DropdownMenuLabel>
      {memberships.map((membership) => (
        <DropdownMenuItem
          key={membership.id}
          disabled={switchTenant.isPending}
          onSelect={() => membership.tenantId !== member?.tenantId && switchTenant.mutate(membership.tenantId)}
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
      <DropdownMenuSeparator />
    </>
  );
}
