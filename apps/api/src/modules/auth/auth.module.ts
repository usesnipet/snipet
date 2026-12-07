import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";

import { env } from "#src/env.js";
import { TenantModule } from "../tenant/tenant.module.js";
import { UserModule } from "../user/user.module.js";

import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";

@Module({
  imports: [JwtModule.register({ secret: env.JWT_SECRET }), UserModule, TenantModule],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [JwtModule, AuthService],
})
export class AuthModule {}
