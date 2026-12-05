import { z } from "zod";

import { baseManifestSchema, driverSchema } from "../../../schemas/manifest.js";

/** The JSON manifest of a knowledge source (s3, upload, ...): its config form and drivers. */
export const knowledgeSourceManifestSchema = baseManifestSchema.extend({
  capabilities: z.object({
    /** Lists the source's documents and hands out their bytes. */
    source: driverSchema,
    healthCheck: driverSchema.optional(),
  }),
});
export type KnowledgeSourceManifest = z.infer<typeof knowledgeSourceManifestSchema>;
