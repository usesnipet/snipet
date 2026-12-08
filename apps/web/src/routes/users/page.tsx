import { Page, PageActions } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InviteMemberDialog } from "@/ee/tenant/dialogs";
import { InvitesTable } from "@/ee/tenant/invites-table";
import { CreateUserDialog } from "@/features/users/components/dialogs";
import { UsersTable } from "@/features/users/components/users-table";
import { useDialog } from "@/lib/dialog";
import { useGetSystemInfo } from "@snipet/client";
import { useListInvites } from "@snipet/client/ee";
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
      {multiTenant ? (
        <Tabs defaultValue="members" className="flex flex-col gap-4">
          <TabsList className="w-fit">
            <TabsTrigger value="members">Members</TabsTrigger>
            <TabsTrigger value="invites" className="gap-1.5">
              Pending invites
              <InviteCount />
            </TabsTrigger>
          </TabsList>
          <TabsContent value="members" className="mt-0">
            <UsersTable />
          </TabsContent>
          <TabsContent value="invites" className="mt-0">
            <InvitesTable />
          </TabsContent>
        </Tabs>
      ) : (
        <UsersTable />
      )}
    </Page>
  );
};

/** Pending invite count for the tab label; mounted only in multi-tenant mode, where the invites API exists. */
function InviteCount() {
  const { data: invites = [] } = useListInvites();
  return invites.length ? <span className="text-muted-foreground tabular-nums">{invites.length}</span> : null;
}
