import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { AuthResponse, TenantMember, User } from "@snipet/shared";

type AuthState = {
  accessToken: string | null;
  accessTokenExpiresAt: string | null;
  refreshToken: string | null;
  user: User | null;
  /** The membership of the session's tenant: the role there and the tenant. Null before the user joins one. */
  member: TenantMember | null;
  /** Stores a session from login, refresh, or entering another tenant. */
  setSession: (session: AuthResponse) => void;
  clearSession: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      accessTokenExpiresAt: null,
      refreshToken: null,
      user: null,
      member: null,
      setSession: (session) =>
        set({
          accessToken: session.accessToken,
          accessTokenExpiresAt: session.expiresAt.toISOString(),
          refreshToken: session.refreshToken,
          user: session.user,
          member: session.member,
        }),
      clearSession: () =>
        set({
          accessToken: null,
          accessTokenExpiresAt: null,
          refreshToken: null,
          user: null,
          member: null,
        }),
    }),
    // Version 1 added `member`: older sessions are dropped, so their users sign in again.
    { name: "snipet-auth", version: 1 },
  ),
);
