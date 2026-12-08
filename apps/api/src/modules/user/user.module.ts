import { Module } from "@nestjs/common";

import { UserService } from "./user.service.js";

/** Users are global, so there are no routes here: admins manage them as tenant members, users themselves through /auth/me. */
@Module({
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
