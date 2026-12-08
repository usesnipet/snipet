import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { useListInvites, useRevokeInvite } from "@snipet/client/ee";

/** The workspace's pending invites, each revocable. */
export function InvitesTable() {
  const { data: invites = [] } = useListInvites();
  const revoke = useRevokeInvite();

  if (!invites.length) {
    return (
      <p className="text-muted-foreground py-8 text-sm">
        No pending invites. Invites you send show up here until they're accepted.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Email</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Expires</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {invites.map((invite) => (
          <TableRow key={invite.id}>
            <TableCell>{invite.email}</TableCell>
            <TableCell className="capitalize">{invite.role}</TableCell>
            <TableCell>{invite.expiresAt.toLocaleDateString()}</TableCell>
            <TableCell className="text-right">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Revoke the invite to ${invite.email}`}
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(invite.id)}
              >
                <X />
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
