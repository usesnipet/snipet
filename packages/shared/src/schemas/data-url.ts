import { z } from "zod";

export const dataUrlSchema = z
  .string()
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Data URL must be a PNG, JPEG or WebP image");

/** An avatar as sent: a new image as a data URL, the current one's URL to keep it, or null to remove it. */
export const avatarInputSchema = z
  .union([dataUrlSchema.max(80_000, "Avatar is too large"), z.url()])
  .nullable()
  .optional();
