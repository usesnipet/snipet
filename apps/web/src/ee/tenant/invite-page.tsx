import { useSearchParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Link } from "@/components/ui/link";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { useCurrentUser, useLogout } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";

import { useAcceptInvite } from "@snipet/client/ee";

import { readInvite } from "./invite-token";
import { useEnterSession } from "./use-enter-session";

/** Where an invite's link lands: accept it signed in with the invited email, or sign up / sign in first. */
export function InvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const invite = readInvite(token);
  const user = useCurrentUser();
  const logout = useLogout();
  const enterSession = useEnterSession();
  const accept = useAcceptInvite();

  if (!invite) return <AuthShell title="This invite link is broken" description="Ask for a new invite." hub="broken" />;

  const here = encodeURIComponent(`${ROUTES.invite}?token=${token}`);
  const description = `Join ${invite.tenantName} as ${invite.role}. The invite is for ${invite.email}.`;

  if (!user) {
    return (
      <AuthShell title="You're invited" description={description}>
        <div className="flex flex-col gap-3">
          <Button asChild className="h-10 w-full text-sm">
            <Link href={`${ROUTES.signup}?invite=${encodeURIComponent(token)}`}>Create an account</Link>
          </Button>
          <Button asChild variant="outline" className="h-10 w-full text-sm">
            <Link href={`${ROUTES.login}?redirect=${here}`}>I already have one: sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (user.email?.toLowerCase() !== invite.email) {
    return (
      <AuthShell
        title="This invite is for someone else"
        description={`You're signed in as ${user.email ?? user.username}, but the invite is for ${invite.email}.`}
      >
        <Button variant="outline" className="h-10 w-full text-sm" onClick={() => logout.mutate()}>
          Sign out
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="You're invited" description={description}>
      <Button
        className="h-10 w-full text-sm"
        disabled={accept.isPending}
        onClick={() => accept.mutate({ token }, { onSuccess: enterSession })}
      >
        {accept.isPending && <Spinner size="sm" />}
        Join {invite.tenantName}
      </Button>
    </AuthShell>
  );
}
