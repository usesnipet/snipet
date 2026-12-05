/** Header with the Unix time, in seconds, the http hooks driver signed the request at. */
export const HOOK_TIMESTAMP_HEADER = "x-snipet-timestamp";

/**
 * Header with `sha256=<hex HMAC-SHA256 of "<timestamp>.<body>">`, keyed with the
 * driver's `secret`. Only sent when the plugin's options set one.
 */
export const HOOK_SIGNATURE_HEADER = "x-snipet-signature";

/** The bytes the signature covers: the timestamp binds the body to a moment, so a captured request can't be replayed later. */
export function hookSignedContent(timestamp: string, body: string): string {
  return `${timestamp}.${body}`;
}
