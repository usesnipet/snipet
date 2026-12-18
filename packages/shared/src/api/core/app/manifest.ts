import { z } from "zod";

import { baseManifestSchema, driverSchema } from "../../../schemas/manifest.js";

/** The JSON manifest of an app (web widget, Telegram, ...): its config form and how end users reach the agent. */
export const appManifestSchema = baseManifestSchema
  .extend({
    /** The app has API keys, for a backend to call Snipet with. */
    issuesApiKeys: z.boolean().default(false),
    /** End users get app tokens, to call Snipet's API themselves; `client` says from where. */
    issuesTokens: z.boolean().default(false),
    capabilities: z
      .object({
        /** A chat platform's messages come in and the agent's replies go out through it (Telegram, Discord). */
        channel: driverSchema.optional(),
        /** Where app tokens may be used from, and whether anonymous end users get one (web widget, SDKs). */
        client: driverSchema.optional(),
      })
      .default({}),
  })
  .refine((manifest) => manifest.issuesTokens === !!manifest.capabilities.client, {
    message: "issuesTokens and the client capability go together",
    path: ["issuesTokens"],
  })
  .refine((manifest) => manifest.capabilities.channel || manifest.issuesApiKeys || manifest.issuesTokens, {
    message: "an app needs a channel, API keys or tokens",
  });
export type AppManifest = z.infer<typeof appManifestSchema>;
