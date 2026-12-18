import { CatalogCard } from "@/components/catalog";
import { Icon } from "@/components/icon";
import { useDialog } from "@/lib/dialog";
import { ArrowRight, Plus } from "lucide-react";

import { AppFormDialog, AppListDialog } from "./dialogs";

import type { RegistryView } from "@/components/catalog";
import type { App } from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";

type AppCatalogCardProps = {
  manifest: AppManifest;
  view: RegistryView<App>;
};

/** One kind of app: opens its list once there are apps of it, the create form before that. */
export function AppCatalogCard({ manifest, view }: AppCatalogCardProps) {
  const { connected, connectionCount } = view;
  const { openDialog } = useDialog();

  const onClick = () => {
    if (connected) openDialog({ component: AppListDialog, props: { manifest } });
    else openDialog({ component: AppFormDialog, props: { manifest } });
  };

  return (
    <CatalogCard
      icon={<Icon name={manifest.name} icon={manifest.icon} />}
      title={manifest.name}
      description={manifest.description}
      tags={view.tags}
      meta={connected ? `${connectionCount} app${connectionCount === 1 ? "" : "s"}` : "No apps yet"}
      onClick={onClick}
      cta={{
        label: connected ? "Manage" : "Connect",
        icon: connected ? <ArrowRight /> : <Plus />,
        variant: connected ? "outline" : "default",
        onClick,
      }}
    />
  );
}
