import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { TenantMember, User } from "@snipet/shared";

export type Session = {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  user: User;
  /** The membership of the session's tenant: the role there and the tenant. */
  member: TenantMember;
};

type AuthState = {
  accessToken: string | null;
  accessTokenExpiresAt: string | null;
  refreshToken: string | null;
  user: User | null;
  member: TenantMember | null;
  setSession: (session: Session) => void;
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
          accessTokenExpiresAt: session.accessTokenExpiresAt,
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
