import { SidebarBrand } from "@/components/sidebar/brand";
import { SidebarNav } from "@/components/sidebar/nav";
import { Sidebar as SidebarContainer } from "@/components/ui/sidebar";
import { useAuthStore } from "@/features/auth/store";
import { ROUTES } from "@/routes";
import { hasRole, Role } from "@snipet/shared";
import { AppWindow, BarChart3, BookOpen, Bot, Plug, Server, Users } from "lucide-react";

import { SidebarFooter } from "./sidebar/footer";

import type { NavEntry } from "@/components/sidebar/types";
/** Whether the signed-in member has at least `role`, read when the nav renders. */
const atLeast = (role: Role) => () => hasRole(useAuthStore.getState().member?.role, role);
const isMaintainer = atLeast(Role.Maintainer);
const isAdmin = atLeast(Role.Admin);

const navItems: NavEntry[] = [
  {
    label: "Build",
    items: [
      { title: "Agents", href: ROUTES.agents, icon: Bot, visible: isMaintainer },
      { title: "LLMs", href: ROUTES.llmConnections, icon: Server, visible: isMaintainer },
      { title: "Plugins", href: ROUTES.plugins, icon: Plug, visible: isMaintainer },
      { title: "Knowledge", href: ROUTES.knowledgeBases, icon: BookOpen, visible: isMaintainer },
      { title: "Apps", href: ROUTES.apps, icon: AppWindow, visible: isMaintainer },
    ],
  },
  {
    label: "Workspace",
    items: [
      { title: "Users", href: ROUTES.users, icon: Users, visible: isAdmin },
      { title: "Usage", href: ROUTES.usage, icon: BarChart3, visible: isMaintainer },
    ],
  },
];

export function Sidebar() {
  return (
    <SidebarContainer>
      <SidebarBrand />
      <SidebarNav navItems={navItems} />
      <SidebarFooter />
    </SidebarContainer>
  );
}
