import { Check, ChevronsUpDown, Plus, Settings2 } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@/components/ui/link";
import { useCurrentMember } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";

import { useMyTenants, useSwitchTenant } from "@snipet/client/ee";

import { useEnterSession } from "./use-enter-session";
import { WorkspaceMark } from "./workspace-mark";

/** The sidebar's top slot: the current workspace, a quick switch to another, and the way to the workspaces area. */
export function WorkspaceSwitcher() {
  const member = useCurrentMember();
  const { data: memberships = [] } = useMyTenants();
  const enterSession = useEnterSession();
  const switchTenant = useSwitchTenant();
  // The list is refetched after a rename; the session's copy is the fallback until it loads.
  const tenant = memberships.find((membership) => membership.tenantId === member?.tenantId)?.tenant ?? member?.tenant;
  const name = tenant?.name ?? "Workspace";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="hover:bg-sidebar-accent flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0">
          <WorkspaceMark tenant={{ name, avatar: tenant?.avatar ?? null }} />
          <span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <span className="block truncate text-sm font-semibold leading-tight">{name}</span>
            <span className="text-sidebar-foreground/55 block text-xs capitalize leading-tight">{member?.role}</span>
          </span>
          <ChevronsUpDown className="text-sidebar-foreground/50 size-4 group-data-[collapsible=icon]:hidden" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Switch workspace</DropdownMenuLabel>
        {memberships.map((membership) => {
          const current = membership.tenantId === member?.tenantId;
          return (
            <DropdownMenuItem
              key={membership.id}
              disabled={switchTenant.isPending}
              onSelect={() => !current && switchTenant.mutate(membership.tenantId, { onSuccess: enterSession })}
            >
              {membership.tenant && <WorkspaceMark tenant={membership.tenant} className="size-6 rounded-md" />}
              <span className="flex-1 truncate">{membership.tenant?.name}</span>
              {current && <Check />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`${ROUTES.welcome}?new`}>
            <Plus />
            New workspace
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={ROUTES.workspaces}>
            <Settings2 />
            Manage workspaces
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
