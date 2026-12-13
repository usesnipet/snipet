import { env } from "#src/env.js";
import { Logger, OnModuleDestroy } from "@nestjs/common";

import { verifyLicenseKey } from "./license-key.js";

import type { LicensePayload } from "./license-key.js";

/** How often a running process rechecks the license's end. */
const EXPIRY_CHECK_INTERVAL_MS = 3600_000;

/**
 * Verifies EE_LICENSE_KEY offline against Snipet's public key: `activate()`
 * fails the boot unless the key is valid for snipet-ee, and a process still
 * running when the license ends exits, so EE never runs unlicensed.
 */
export class LicenseService implements OnModuleDestroy {
  private readonly logger = new Logger(LicenseService.name);
  private timer?: NodeJS.Timeout;
  private license?: LicensePayload;

  constructor(private readonly licenseKey = env.EE_LICENSE_KEY ?? "") {}

  /** Verifies the key and starts the expiry check; throws if the key is refused. */
  activate(): LicensePayload {
    this.license = verifyLicenseKey(this.licenseKey, { product: "snipet-ee" });
    this.timer = setInterval(() => this.exitIfExpired(), EXPIRY_CHECK_INTERVAL_MS).unref();
    this.logger.log(`EE license for ${this.license.sub}, valid until ${this.license.exp}`);
    return this.license;
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private exitIfExpired() {
    if (new Date(this.license!.exp) > new Date()) return;
    this.logger.error(`EE license ended ${this.license!.exp}; stopping.`);
    process.exit(1);
  }
}
