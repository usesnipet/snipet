import logo from "@/assets/logo.svg";
import { Link } from "@/components/ui/link";
import { SidebarHeader } from "@/components/ui/sidebar";
import { WorkspaceSwitcher } from "@/ee/tenant/workspace-switcher";
import { useGetSystemInfo } from "@snipet/client";

import { SidebarModeSwitch } from "./mode-switch";

/**
 * The top of every sidebar, the same in chat and in the admin pages: the workspace (or the product
 * mark when there is only one), then the Chat | Manage switch. Side-specific header content goes in children.
 */
export function SidebarBrand({ children }: { children?: React.ReactNode }) {
  const { data: systemInfo } = useGetSystemInfo();

  return (
    <SidebarHeader className="gap-3 px-3 py-4">
      {systemInfo?.multiTenant ? (
        <WorkspaceSwitcher />
      ) : (
        <Link
          href="/"
          className="flex items-center gap-2.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <img src={logo} alt="Snipet" className="size-7" />
          <span className="text-[15px] font-semibold group-data-[collapsible=icon]:hidden">Snipet</span>
        </Link>
      )}
      <SidebarModeSwitch />
      {children}
    </SidebarHeader>
  );
}
