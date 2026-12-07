import { z } from "zod";

export const systemInfoSchema = z.object({
  version: z.string(),
  /** Several tenants, joined by signup and invites (Enterprise); else one, whose admin creates the users. */
  multiTenant: z.boolean(),
});
export type SystemInfo = z.infer<typeof systemInfoSchema>;
