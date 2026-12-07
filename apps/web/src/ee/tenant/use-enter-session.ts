import { useAuthStore } from "@/features/auth/store";
import { useNavigate } from "@/hooks/use-navigate";
import { queryClient } from "@/lib/query-client";
import { ROUTES } from "@/routes";

import type { AuthResponse } from "@snipet/shared";

/** Switches to a session in another tenant: drops the old tenant's cached data and starts over at the chat. */
export function useEnterSession() {
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  return (session: AuthResponse) => {
    setSession(session);
    queryClient.clear();
    navigate(ROUTES.chat, { replace: true });
  };
}
