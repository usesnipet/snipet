import { AppContext } from "#src/common/context/app-context.js";

import { AgentRunService } from "./agent-run.service.js";

import type { EntityManager } from "typeorm";

const appAgentId = "00000000-0000-4000-8000-000000000001";
const otherAgentId = "00000000-0000-4000-8000-000000000002";

/** A service whose every repository finds `app`. */
function serviceWith(app: { id: string; agentId: string | null } | null) {
  const manager = { getRepository: () => ({ findOne: () => Promise.resolve(app) }) } as unknown as EntityManager;
  const unused = {} as never;
  const service = new AgentRunService(manager, unused, unused, unused, unused, unused);
  return (ctx: AppContext, requested?: string) =>
    (service as unknown as { agentIdOf: (ctx: AppContext, requested?: string) => Promise<string> }).agentIdOf(
      ctx,
      requested,
    );
}

const endUser = AppContext.create("test")
  .withAuth({
    type: "appToken",
    token: { sub: "u-1", user: {}, app: { id: "app-1", name: "Shop" } },
    endUserId: "end-user-1",
  })
  .unscoped();
const panelUser = AppContext.create("test").withAuth({
  type: "user",
  user: { id: "user-1", name: null, tenantId: null } as never,
});

describe("AgentRunService agent of a run", () => {
  it("gives an app's end users the app's agent", async () => {
    const agentIdOf = serviceWith({ id: "app-1", agentId: appAgentId });

    await expect(agentIdOf(endUser)).resolves.toBe(appAgentId);
    await expect(agentIdOf(endUser, appAgentId)).resolves.toBe(appAgentId);
    await expect(agentIdOf(endUser, otherAgentId)).rejects.toThrow("the app talks to another agent");
  });

  it("refuses an app whose agent was deleted", async () => {
    await expect(serviceWith({ id: "app-1", agentId: null })(endUser)).rejects.toThrow("the app has no agent");
  });

  it("lets anyone else name the agent, and requires it", async () => {
    const agentIdOf = serviceWith(null);

    await expect(agentIdOf(panelUser, otherAgentId)).resolves.toBe(otherAgentId);
    await expect(agentIdOf(panelUser)).rejects.toThrow("agentId is required");
  });
});
