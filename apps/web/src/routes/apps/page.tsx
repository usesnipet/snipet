import { RegistryCatalog, UninstalledCatalogCard } from "@/components/catalog";
import { Page } from "@/components/page";
import { AppCatalogCard } from "@/features/app/components/app-catalog-card";
import { useAppManifests, useDeleteApp, useListApps } from "@snipet/client";

import type { App } from "@snipet/shared";

const appKeyOf = (app: App) => app.appKey;

export const AppsPage = () => {
  const manifests = useAppManifests();
  const apps = useListApps({ searchParams: { take: 500 } });
  const { mutateAsync: deleteApp } = useDeleteApp();

  return (
    <Page
      title="Apps"
      description="Where people chat with your agents: your site, a chat platform, your own client. Each type can have several apps."
      documentTitle="Apps"
    >
      <RegistryCatalog
        registry={manifests.data ?? []}
        connections={apps.data?.data ?? []}
        keyOf={appKeyOf}
        isLoading={manifests.isLoading || apps.isLoading}
        isError={manifests.isError || apps.isError}
        onRetry={() => {
          void manifests.refetch();
          void apps.refetch();
        }}
        noun="apps"
        renderItem={(view) => {
          const manifest = manifests.data?.find((candidate) => candidate.key === view.key);
          return manifest ? (
            <AppCatalogCard manifest={manifest} view={view} />
          ) : (
            <UninstalledCatalogCard
              view={view}
              noun="app"
              deleteConsequence="Their API keys and chats are deleted too."
              onDelete={deleteApp}
            />
          );
        }}
      />
    </Page>
  );
};
