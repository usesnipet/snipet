import { ConfirmDialog, DeleteDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateFormat } from "@/components/ui/date";
import { useCurrentMember } from "@/features/auth/hooks";
import { handleRefreshToken } from "@/lib/configure-http";
import { useDialog } from "@/lib/dialog";
import { useDeleteMember, useGetSystemInfo, useListMembers, useTransferRoot } from "@snipet/client";
import { Role } from "@snipet/shared";
import { CrownIcon, PencilIcon, Trash2Icon } from "lucide-react";

import { UpdateUserDialog } from "./dialogs";

import type { DataTableColumn, DataTablePagination } from "@/components/data-table";
import type { TenantMember } from "@snipet/shared";

function useUsersListQuery(pagination: DataTablePagination) {
  return useListMembers({ searchParams: pagination });
}

/**
 * Edit and remove, for anyone but the root, whom nobody else changes. The root also
 * gets a way to hand the workspace to an admin.
 */
function RowActions({ member }: { member: TenantMember }) {
  const { openDialog } = useDialog();
  const { mutateAsync: deleteMember } = useDeleteMember();
  const { mutateAsync: transferRoot } = useTransferRoot();
  const currentMember = useCurrentMember();
  const isCallerRoot = currentMember?.role === Role.Root;
  // Multi-tenant, deleting removes the membership; the account stays its owner's.
  const info = useGetSystemInfo();
  const multiTenant = info.data?.multiTenant ?? false;

  const openDelete = () =>
    openDialog({
      component: DeleteDialog,
      props: {
        title: multiTenant ? "Remove from workspace?" : "Delete user?",
        description: multiTenant ? (
          <>
            <span className="font-medium text-foreground">{member.user!.name}</span> will lose access to this workspace.
            Their account stays.
          </>
        ) : (
          <>
            This will permanently delete <span className="font-medium text-foreground">{member.user!.name}</span>. This
            action cannot be undone.
          </>
        ),
        onConfirm: () => deleteMember(member.id),
      },
    });

  const openTransfer = () =>
    openDialog({
      component: ConfirmDialog,
      props: {
        title: "Transfer the workspace?",
        description: (
          <>
            <span className="font-medium text-foreground">{member.user!.name}</span> becomes its root, the only one who
            can delete it, and you become an admin.
          </>
        ),
        confirmLabel: "Transfer",
        onConfirm: async () => {
          await transferRoot(member.id);
          // The session still says root: a refresh brings the new role.
          await handleRefreshToken();
        },
      },
    });

  if (member.role === Role.Root) return null;

  return (
    <div className="flex items-center justify-end gap-1">
      {isCallerRoot && member.role === Role.Admin && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Make root" onClick={openTransfer}>
          <CrownIcon />
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Edit user"
        onClick={() => openDialog({ component: UpdateUserDialog, props: { member } })}
      >
        <PencilIcon />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Delete user" onClick={openDelete}>
        <Trash2Icon />
      </Button>
    </div>
  );
}

const columns: DataTableColumn<TenantMember>[] = [
  { id: "name", header: "Name", cell: (member) => member.user!.name },
  { id: "username", header: "Username", cell: (member) => member.user!.username },
  {
    id: "role",
    header: "Role",
    cell: (member) => (
      <Badge
        variant={member.role === Role.Root || member.role === Role.Admin ? "default" : "secondary"}
        className="capitalize"
      >
        {member.role}
      </Badge>
    ),
  },
  {
    id: "created",
    header: "Created",
    cell: (member) => <DateFormat date={member.createdAt} />,
  },
  {
    id: "actions",
    header: "",
    headerClassName: "w-0",
    className: "text-right",
    cell: (member) => <RowActions member={member} />,
  },
];

export function UsersTable() {
  return (
    <DataTable
      columns={columns}
      useQuery={useUsersListQuery}
      getRowKey={(member) => member.id}
      emptyMessage="No users yet."
    />
  );
}
