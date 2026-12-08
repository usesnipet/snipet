import { AgentAvatar } from "@/features/agent/components/agent-avatar";

import type { Tenant } from "@snipet/shared";

/** A workspace's picture, or a monogram colored from its name, so the same workspace looks the same everywhere. */
export function WorkspaceMark({ tenant, className }: { tenant: Pick<Tenant, "name" | "avatar">; className?: string }) {
  return <AgentAvatar avatar={tenant.avatar} name={tenant.name} className={className ?? "size-8"} />;
}
