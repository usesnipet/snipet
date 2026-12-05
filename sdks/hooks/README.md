# @snipet/hooks

Types and a request handler for [Snipet](https://github.com/usesnipet/snipet) plugin hooks served over HTTP.

A plugin whose `hooks` capability uses the `http` driver gets every event posted as JSON to its URL; the response body
is the handler's reply. This package validates the event, runs your function for its hook and answers with its result.

```sh
npm install @snipet/hooks zod
```

## Fetch-style servers (Hono, Next.js, Bun, Deno, Workers)

```ts
import { createHookHandler, HookAction } from "@snipet/hooks";

const handler = createHookHandler({
  "tool.before": (event) =>
    event.payload.call.name === "delete_account"
      ? { action: HookAction.DENY, reason: "Not allowed from chat" }
      : { action: HookAction.CONTINUE },
  "run.end": async (event) => {
    await saveUsage(event.agent.id, event.payload.usage);
    return { action: HookAction.CONTINUE };
  },
});

export const POST = handler; // Next.js route handler
```

## Servers that parse JSON (Express, Nest, Fastify)

```ts
import { handleHook, InvalidHookEventError } from "@snipet/hooks";

app.post("/hooks", async (req, res, next) => {
  try {
    res.json(await handleHook(handlers, req.body));
  } catch (error) {
    if (error instanceof InvalidHookEventError) res.status(400).json({ error: error.message });
    else next(error);
  }
});
```

## Behavior

- Each function gets the event typed for its hook and may reply with any action that hook accepts (`HookAction.CONTINUE`,
  `MODIFY`, `DENY`, `RESPOND`, `STOP`; the types only allow the ones the hook takes). `state` in a reply is merged into the plugin's state for the run.
- A hook without a function, or one newer than this package, is answered with `{ "action": "continue" }`.
- A body that is not a valid event gets a 400. A function that throws becomes a 500, which the runner handles per the
  handler's `onFailure`.
- `event.id` is unique per dispatch: use it as the idempotency key.

## Authentication

Set `secret` in the plugin's `http` driver options (from a connection field marked `secret: true`) and the driver signs
every request:

```json
{ "driver": "http", "options": { "url": "{{ connection.url }}/hooks", "secret": "{{ connection.signingSecret }}" } }
```

- `x-snipet-timestamp`: Unix time, in seconds.
- `x-snipet-signature`: `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the secret.

`createHookHandler(handlers, { secret })` answers requests without a valid signature with 401. On servers that parse
JSON, check the raw body before calling `handleHook`:

```ts
import { verifyHookSignature } from "@snipet/hooks";

if (!(await verifyHookSignature(secret, req.rawBody, req.headers))) return res.status(401).end();
```

A signature older than `toleranceSeconds` (default 300) fails, so a captured request can't be replayed later.

Without a secret, the driver still sends the headers set in its options: a static `authorization: Bearer <token>` works
too, checked by your server before calling the handler.
