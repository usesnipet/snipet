import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { createHookHandler, HookAction, verifyHookSignature } from "../dist/index.mjs";

const event = {
  id: "0a1b2c3d-0000-4000-8000-000000000000",
  hook: "tool.before",
  payload: { call: { type: "tool_call", id: "c1", name: "rm", arguments: {} }, tool: { id: "t1", name: "rm" } },
  occurredAt: "2026-10-16T14:32:05.123Z",
  run: {
    id: "0a1b2c3d-0000-4000-8000-000000000001",
    sessionId: "0a1b2c3d-0000-4000-8000-000000000002",
    turn: 1,
    status: "running",
    createdAt: "2026-10-16T14:32:05.123Z",
  },
  agent: { id: "0a1b2c3d-0000-4000-8000-000000000003", name: "Agent" },
  owner: { userId: "u1", appId: null, externalUserId: null, name: null },
  settings: {},
  state: {},
};

const handler = createHookHandler({
  "tool.before": (received) => ({ action: "deny", reason: `no ${received.payload.call.name}` }),
});

/** Posts `body` to the handler; resolves its status and JSON reply. */
async function post(body) {
  const response = await handler(new Request("http://hooks.test", { method: "POST", body }));
  return { status: response.status, reply: await response.json() };
}

test("runs the hook's handler on a valid event", async () => {
  assert.deepEqual(await post(JSON.stringify(event)), { status: 200, reply: { action: "deny", reason: "no rm" } });
});

test("continues on hooks without a handler, and on hooks newer than the SDK", async () => {
  for (const hook of ["run.start", "run.unknown"]) {
    assert.deepEqual(await post(JSON.stringify({ ...event, hook })), { status: 200, reply: { action: "continue" } });
  }
});

test("rejects bodies that are not a hook event", async () => {
  for (const body of ["{", "{}", JSON.stringify({ ...event, payload: {} })]) {
    assert.equal((await post(body)).status, 400, body);
  }
});

/** Headers as the http driver signs `body` with `secret`, `ageSeconds` ago. */
function signed(secret, body, ageSeconds = 0) {
  const timestamp = String(Math.floor(Date.now() / 1000) - ageSeconds);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return { "x-snipet-timestamp": timestamp, "x-snipet-signature": `sha256=${signature}` };
}

test("verifies signatures made like the http driver's", async () => {
  const body = JSON.stringify(event);
  assert.equal(await verifyHookSignature("s", body, signed("s", body)), true);
  assert.equal(await verifyHookSignature("s", new TextEncoder().encode(body), new Headers(signed("s", body))), true);
  assert.equal(await verifyHookSignature("other", body, signed("s", body)), false, "wrong secret");
  assert.equal(await verifyHookSignature("s", `${body} `, signed("s", body)), false, "tampered body");
  assert.equal(await verifyHookSignature("s", body, signed("s", body, 301)), false, "too old");
  assert.equal(await verifyHookSignature("s", body, {}), false, "unsigned");
});

test("a handler with a secret rejects unsigned requests and runs signed ones", async () => {
  const guarded = createHookHandler({ "tool.before": () => ({ action: "continue" }) }, { secret: "s" });
  const body = JSON.stringify(event);
  const post = (headers) => guarded(new Request("http://hooks.test", { method: "POST", body, headers }));
  assert.equal((await post({})).status, 401);
  assert.equal((await post(signed("s", body))).status, 200);
});

test("binds class handlers to their instance", async () => {
  class Handlers {
    reason = "from this";
    "tool.before"() {
      return { action: "deny", reason: this.reason };
    }
  }
  const bound = createHookHandler(new Handlers());
  const response = await bound(new Request("http://hooks.test", { method: "POST", body: JSON.stringify(event) }));
  assert.deepEqual(await response.json(), { action: "deny", reason: "from this" });
});
