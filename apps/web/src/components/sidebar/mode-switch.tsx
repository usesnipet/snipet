import { useLocation } from "react-router";

import { Link } from "@/components/ui/link";
import { useCurrentMember } from "@/features/auth/hooks";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/routes";
import { hasRole, Role } from "@snipet/shared";

/** Admin pages all live under this prefix, so one check tells the two sides apart. */
const MANAGE_PREFIX = "/admin";

/**
 * Chat | Manage, in the same spot on both sides, so moving between using and configuring
 * the workspace is one click either way. Members only chat, so they don't see it.
 */
export function SidebarModeSwitch() {
  const member = useCurrentMember();
  const { pathname } = useLocation();
  if (!hasRole(member?.role, Role.Maintainer)) return null;

  const managing = pathname.startsWith(MANAGE_PREFIX);
  const modes = [
    { label: "Chat", href: ROUTES.chat, active: !managing },
    { label: "Manage", href: ROUTES.agents, active: managing },
  ];

  return (
    <nav
      aria-label="Sidebar mode"
      className="bg-sidebar-accent/60 grid grid-cols-2 gap-0.5 rounded-lg p-0.5 group-data-[collapsible=icon]:hidden"
    >
      {modes.map((mode) => (
        <Link
          key={mode.label}
          href={mode.href}
          aria-current={mode.active ? "page" : undefined}
          className={cn(
            "focus-visible:ring-sidebar-ring rounded-md py-1 text-center text-[13px] font-medium outline-none transition-colors focus-visible:ring-2",
            mode.active
              ? "bg-sidebar text-sidebar-foreground shadow-xs"
              : "text-sidebar-foreground/60 hover:text-sidebar-foreground",
          )}
        >
          {mode.label}
        </Link>
      ))}
    </nav>
  );
}
