import { Driver } from "#src/core/manifest/driver.js";
import { safeFetch } from "#src/infra/http/safe-fetch.js";
import { ALL_HOOKS, HOOK_SIGNATURE_HEADER, HOOK_TIMESTAMP_HEADER, hookSignedContent } from "@snipet/shared/core";
import { createHmac } from "node:crypto";
import { z } from "zod";

import type { HookContext, HookDriver } from "#src/core/plugin/driver.js";
import type { HookEvent, HookResult } from "@snipet/shared/core";

const optionsSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  headers: z.record(z.string(), z.string()).optional(),
  secret: z.string().optional(),
});
type HttpHooksOptions = z.infer<typeof optionsSchema>;

/** The timestamp and signature headers of `body`, so the service can tell the request came from us. */
function signatureHeaders(secret: string, body: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", secret).update(hookSignedContent(timestamp, body)).digest("hex");
  return { [HOOK_TIMESTAMP_HEADER]: timestamp, [HOOK_SIGNATURE_HEADER]: `sha256=${signature}` };
}

/**
 * Posts each event as JSON to a URL; the response body is the handler's reply.
 * The runner validates the reply against the hook's result schema, so the
 * service may answer any action the hook accepts.
 */
export class HttpHooksDriver extends Driver(optionsSchema) implements HookDriver<HttpHooksOptions> {
  readonly key = "http";
  readonly hooks = ALL_HOOKS;

  async handle(
    event: HookEvent,
    { url, headers, secret }: HttpHooksOptions,
    { signal }: HookContext,
  ): Promise<HookResult> {
    const body = JSON.stringify(event);
    const response = await safeFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers, ...(secret ? signatureHeaders(secret, body) : {}) },
      body,
      signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as HookResult;
  }
}
