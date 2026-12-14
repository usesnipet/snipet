import { z } from "zod";

import { baseManifestSchema, driverSchema } from "../../../schemas/manifest.js";

/** The JSON manifest of an app (web widget, Telegram, ...): its config form and how end users reach the agent. */
export const appManifestSchema = baseManifestSchema.extend({
  capabilities: z
    .object({
      /** A chat platform's messages come in and the agent's replies go out through it (Telegram, Discord). */
      channel: driverSchema.optional(),
      /** End users call Snipet's API directly with app tokens (web widget, SDKs); it says from where and whether anonymously. */
      client: driverSchema.optional(),
    })
    .refine((c) => c.channel || c.client, "an app needs a channel or a client"),
});
export type AppManifest = z.infer<typeof appManifestSchema>;
