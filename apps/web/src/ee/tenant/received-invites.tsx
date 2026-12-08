import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { useAcceptReceivedInvite, useDeclineReceivedInvite, useReceivedInvites } from "@snipet/client/ee";

import { useEnterSession } from "./use-enter-session";
import { WorkspaceMark } from "./workspace-mark";

/**
 * Workspaces that invited the signed-in user, to join or decline without the
 * emailed link. The dashed border marks them as not joined yet. Renders nothing
 * when there are none.
 */
export function ReceivedInvites({ className }: { className?: string }) {
  const { data: invites = [] } = useReceivedInvites();
  const accept = useAcceptReceivedInvite();
  const decline = useDeclineReceivedInvite();
  const enterSession = useEnterSession();
  const busy = accept.isPending || decline.isPending;

  if (!invites.length) return null;

  return (
    <section aria-labelledby="received-invites" className={className}>
      <h2 id="received-invites" className="text-sm font-medium">
        {invites.length === 1 ? "You're invited to a workspace" : `You're invited to ${invites.length} workspaces`}
      </h2>
      <ul className="border-border mt-3 divide-y divide-dashed rounded-xl border border-dashed">
        {invites.map((invite) => {
          const joining = accept.isPending && accept.variables === invite.id;
          const declining = decline.isPending && decline.variables === invite.id;
          return (
            <li key={invite.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
              <WorkspaceMark tenant={invite.tenant} className="size-10" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{invite.tenant.name}</p>
                <p className="text-muted-foreground text-sm">
                  Join as <span className="capitalize">{invite.role}</span>, until{" "}
                  {invite.expiresAt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </p>
              </div>
              <div className="flex gap-2 max-sm:w-full max-sm:justify-end">
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => decline.mutate(invite.id)}>
                  {declining && <Spinner size="sm" />}
                  Decline
                </Button>
                <Button size="sm" disabled={busy} onClick={() => accept.mutate(invite.id, { onSuccess: enterSession })}>
                  {joining && <Spinner size="sm" />}
                  Join
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
