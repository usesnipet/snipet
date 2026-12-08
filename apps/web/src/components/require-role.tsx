import { useCurrentMember } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";
import { hasRole } from "@snipet/shared";
import { Navigate, Outlet } from "react-router";

import type { Role } from "@snipet/shared";

/** Renders the nested routes for members with at least `role`; higher roles pass too. */
export function RequireRole({ role }: { role: Role }) {
  const member = useCurrentMember();

  if (!hasRole(member?.role, role)) return <Navigate to={ROUTES.chat} replace />;
  return <Outlet />;
}
