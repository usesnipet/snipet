import { Module } from "@nestjs/common";

import { EndUserService } from "./end-user.service.js";

@Module({
  providers: [EndUserService],
  exports: [EndUserService],
})
export class EndUserModule {}
