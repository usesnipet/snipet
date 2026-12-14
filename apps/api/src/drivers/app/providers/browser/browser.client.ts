import { Driver } from "#src/core/manifest/driver.js";
import { z } from "zod";

import type { ClientDriver } from "#src/core/app/driver.js";

/** Bare origin ("https://app.example.com"): matched exactly against the Origin header. */
const originSchema = z
  .string()
  .refine((s) => URL.canParse(s) && new URL(s).origin === s, "must be an origin like https://app.example.com");

const optionsSchema = z
  .strictObject({
    /** Sites allowed to use the app from a browser; empty allows any site. */
    allowedOrigins: z.array(originSchema).default([]),
    /** Visitors chat without the app's backend issuing them tokens. */
    public: z.boolean().default(false),
  })
  // Anonymous access is checked by Origin alone, so it needs origins to check against.
  .refine((options) => !options.public || options.allowedOrigins.length > 0, {
    message: "add at least one origin to allow anonymous users",
    path: ["allowedOrigins"],
  });
type BrowserClientOptions = z.infer<typeof optionsSchema>;

/**
 * Browsers, e.g. the web widget. A leaked token only works from the allowed
 * origins; servers send no Origin and aren't checked.
 */
export class BrowserClientDriver extends Driver(optionsSchema) implements ClientDriver<BrowserClientOptions> {
  readonly key = "browser";

  allowsOrigin(origin: string | undefined, { allowedOrigins }: BrowserClientOptions): boolean {
    return !origin || !allowedOrigins.length || allowedOrigins.includes(origin);
  }

  allowsAnonymous(options: BrowserClientOptions): boolean {
    return options.public;
  }
}
