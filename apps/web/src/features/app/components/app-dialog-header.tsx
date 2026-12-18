import { Icon } from "@/components/icon";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import type { AppManifest } from "@snipet/shared/core";

type AppDialogHeaderProps = {
  manifest: AppManifest;
  title: string;
  description: string;
};

/** Header of the app dialogs: the kind's icon beside the title, so it's clear which platform they're about. */
export function AppDialogHeader({ manifest, title, description }: AppDialogHeaderProps) {
  return (
    <DialogHeader className="flex-row items-start gap-3 text-left">
      <Icon name={manifest.name} icon={manifest.icon} className="shrink-0" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
    </DialogHeader>
  );
}
