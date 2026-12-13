import { Module } from "@nestjs/common";

import { LicenseService } from "./license.service.js";

/** Checks the EE license before the app starts: a refused key throws in the factory and fails the boot. */
@Module({
  providers: [
    {
      provide: LicenseService,
      useFactory: () => {
        const licenseService = new LicenseService();
        licenseService.activate();
        return licenseService;
      },
    },
  ],
})
export class LicenseModule {}
