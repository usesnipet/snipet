import { Page, PageActions } from "@/components/page";
import { Button } from "@/components/ui/button";
import { InviteMemberDialog } from "@/ee/tenant/dialogs";
import { InvitesTable } from "@/ee/tenant/invites-table";
import { CreateUserDialog } from "@/features/users/components/dialogs";
import { UsersTable } from "@/features/users/components/users-table";
import { useDialog } from "@/lib/dialog";
import { useGetSystemInfo } from "@snipet/client";
import { Mail, Plus } from "lucide-react";

export const UsersPage = () => {
  const { openDialog } = useDialog();
  // Multi-tenant, people join by invite and own their accounts.
  const info = useGetSystemInfo();
  const multiTenant = info.data?.multiTenant ?? false;

  const openCreate = () => {
    openDialog({ component: CreateUserDialog, props: {} });
  };

  return (
    <Page title="Users" description="Manage who can sign in to Snipet and what they can do." documentTitle="Users">
      <PageActions>
        {multiTenant ? (
          <Button onClick={() => openDialog({ component: InviteMemberDialog, props: {} })}>
            <Mail className="size-4" /> Invite
          </Button>
        ) : (
          <Button onClick={openCreate}>
            <Plus className="size-4" /> Add user
          </Button>
        )}
      </PageActions>
      <UsersTable />
      {multiTenant && <InvitesTable />}
    </Page>
  );
};
