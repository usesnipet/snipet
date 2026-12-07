import { Mail } from "lucide-react";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useDialog } from "@/lib/dialog";

import { ChangeEmailDialog } from "./dialogs";

/** The user menu's account actions. */
export function AccountMenuItems() {
  const { openDialog } = useDialog();
  return (
    <DropdownMenuItem onSelect={() => openDialog({ component: ChangeEmailDialog, props: {} })}>
      <Mail />
      Change email
    </DropdownMenuItem>
  );
}
