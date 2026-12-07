import { useCurrentMember } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";
import { hasRole, Role } from "@snipet/shared";
import { Navigate, Outlet } from "react-router";

export function RequireRole({ role }: { role: Role | Role[] }) {
  const member = useCurrentMember();
  const roles = Array.isArray(role) ? role : [role];

  if (!hasRole(member?.role, roles)) return <Navigate to={ROUTES.chat} replace />;
  return <Outlet />;
}
