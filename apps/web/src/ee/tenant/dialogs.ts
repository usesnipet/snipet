import { lazyNamed } from "@/lib/lazy-named";

/** Enterprise dialogs, loaded on first open. */
export const InviteMemberDialog = lazyNamed(() => import("./invite-member-dialog"), "InviteMemberDialog");
