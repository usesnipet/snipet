import type { AppManifest } from "@snipet/shared/core";

/**
 * Whether the app uses API keys: its end users call the API directly, with
 * tokens its backend issues (the `client` capability). An app with only a
 * `channel` needs none. False while the manifest loads.
 */
export const takesApiKeys = (manifest?: AppManifest): boolean => !!manifest?.capabilities.client;
