/** What error messages call an entity: its class name without the `Entity` suffix, which clients shouldn't see. */
export function entityLabel(metadata: { name: string }): string {
  return metadata.name.replace(/Entity$/, "");
}
