import { lazyNamed } from "@/lib/lazy-named";

/** Account dialogs, loaded on first open. */
export const ChangeEmailDialog = lazyNamed(() => import("./change-email-dialog"), "ChangeEmailDialog");
