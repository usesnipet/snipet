import { Module } from "@nestjs/common";

import { UserModule } from "../user/user.module.js";

import { TenantMemberController } from "./tenant-member.controller.js";
import { TenantMemberService } from "./tenant-member.service.js";

@Module({
  imports: [UserModule],
  controllers: [TenantMemberController],
  providers: [TenantMemberService],
  exports: [TenantMemberService],
})
export class TenantModule {}
