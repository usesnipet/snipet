import { useCurrentMember, useIsAuthenticated } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";
import { Navigate, Outlet, useLocation } from "react-router";

/** Signed in, and in a tenant unless `anyTenant`: a user in none yet goes to onboarding. */
export function RequireAuth({ anyTenant = false }: { anyTenant?: boolean }) {
  const isAuthenticated = useIsAuthenticated();
  const member = useCurrentMember();
  const location = useLocation();

  if (!isAuthenticated) {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`${ROUTES.login}?redirect=${redirect}`} replace />;
  }
  if (!anyTenant && !member) return <Navigate to={ROUTES.welcome} replace />;

  return <Outlet />;
}
