import {
  HOOK_SIGNATURE_HEADER,
  HOOK_TIMESTAMP_HEADER,
  HookAction,
  hookEventSchemaOf,
  hookNameSchema,
  hookSignedContent,
} from "@snipet/shared/core";
import { z } from "zod";

import type { HookEvent, HookName, HookResult } from "@snipet/shared/core";

export { HOOK_SIGNATURE_HEADER, HOOK_TIMESTAMP_HEADER } from "@snipet/shared/core";
export { HOOK_ACTIONS, HOOKS, HookAction, HookName, HookToolErrorReason, hookEventSchemaOf } from "@snipet/shared/core";
export type { HookEvent, HookPayload, HookResult } from "@snipet/shared/core";
export { LLMMessagePartType, LLMRole } from "@snipet/shared/core";
export type { LLMMessage, LLMMessagePart } from "@snipet/shared/core";

/** One function per hook the service handles; a hook without one goes on unchanged. */
export type HookHandlers = {
  [K in HookName]?: (event: HookEvent<K>) => HookResult<K> | Promise<HookResult<K>>;
};

/** The request body is not a hook event; the request handler answers it with 400. */
export class InvalidHookEventError extends Error {}

/**
 * Validates `body` as a hook event and runs its handler. For servers that
 * already parse JSON (Express, Nest, Fastify): reply with the result as JSON.
 */
export async function handleHook(handlers: HookHandlers, body: unknown): Promise<HookResult> {
  const name = (body as { hook?: unknown } | null)?.hook;
  if (typeof name !== "string") throw new InvalidHookEventError("missing hook");
  const hook = hookNameSchema.safeParse(name);
  // A hook newer than this SDK, or one the service doesn't handle, goes on unchanged.
  if (!hook.success || !handlers[hook.data]) return { action: HookAction.CONTINUE };
  const event = hookEventSchemaOf(hook.data).safeParse(body);
  if (!event.success) throw new InvalidHookEventError(z.prettifyError(event.error));
  const handler = handlers[hook.data] as (event: HookEvent) => HookResult | Promise<HookResult>;
  // call, not a bare invocation: handlers may be a class instance whose methods use `this`.
  return handler.call(handlers, event.data);
}

/** Request headers as a fetch `Headers` or Node's `IncomingHttpHeaders` (lowercase keys). */
export type HookRequestHeaders = Headers | Record<string, string | string[] | undefined>;

export type VerifyHookSignatureOptions = {
  /** How old, in seconds, a signed request may be before it counts as a replay. Default 300. */
  toleranceSeconds?: number;
};

function headerOf(headers: HookRequestHeaders, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Whether `body` (the raw request body, exactly as received) carries a valid
 * signature for `secret`, made within `toleranceSeconds`. The plugin's `http`
 * driver signs when its options set `secret`. Uses Web Crypto, so it runs on
 * Node, Bun, Deno and Workers alike.
 */
export async function verifyHookSignature(
  secret: string,
  body: string | Uint8Array,
  headers: HookRequestHeaders,
  { toleranceSeconds = 300 }: VerifyHookSignatureOptions = {},
): Promise<boolean> {
  const timestamp = headerOf(headers, HOOK_TIMESTAMP_HEADER);
  const signature = /^sha256=([0-9a-f]{64})$/.exec(headerOf(headers, HOOK_SIGNATURE_HEADER) ?? "")?.[1];
  if (!timestamp || !/^\d+$/.test(timestamp) || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds) return false;

  const encoder = new TextEncoder();
  const text = typeof body === "string" ? body : new TextDecoder().decode(body);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const signatureBytes = Uint8Array.from(signature.match(/../g)!, (byte) => parseInt(byte, 16));
  // subtle.verify compares in constant time, unlike comparing the hex strings.
  return crypto.subtle.verify("HMAC", key, signatureBytes, encoder.encode(hookSignedContent(timestamp, text)));
}

export type HookHandlerOptions = {
  /** Rejects requests not signed with it, as the plugin's `http` driver does when its options set `secret`. */
  secret?: string;
} & VerifyHookSignatureOptions;

/**
 * A fetch-style handler (Hono, Next.js, Bun, Deno, Workers) for the URL the
 * plugin's `http` driver posts to. A handler that throws becomes a 500, which
 * the runner treats per the hook's `onFailure`.
 */
export function createHookHandler(
  handlers: HookHandlers,
  { secret, ...verifyOptions }: HookHandlerOptions = {},
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    // The signature covers the exact bytes sent, so read the text before parsing it.
    const body = await request.text();
    if (secret && !(await verifyHookSignature(secret, body, request.headers, verifyOptions))) {
      return Response.json({ error: "invalid signature" }, { status: 401 });
    }
    try {
      return Response.json(await handleHook(handlers, JSON.parse(body)));
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof InvalidHookEventError) {
        return Response.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }
  };
}
