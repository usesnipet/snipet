import { AppDriversModule } from "#src/drivers/app/app.module.js";
import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module.js";

import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";

@Module({
  imports: [AuthModule, AppDriversModule],
  controllers: [AppController],
  providers: [AppService],
  exports: [AppService],
})
export class AppsModule {}
