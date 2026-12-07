import type { InvitePayload } from "@snipet/shared/ee";

/** The invite a token carries, read without checking its signature: only to show it; the API checks it on accept. */
export function readInvite(token: string | null): InvitePayload | null {
  try {
    const part = token!.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(part), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as InvitePayload;
  } catch {
    return null;
  }
}
