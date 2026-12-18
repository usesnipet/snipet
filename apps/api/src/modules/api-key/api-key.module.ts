import { AppDriversModule } from "#src/drivers/app/app.module.js";
import { Module } from "@nestjs/common";

import { ApiKeyController, ApiKeyMeController } from "./api-key.controller.js";
import { ApiKeyService } from "./api-key.service.js";

@Module({
  imports: [AppDriversModule],
  controllers: [ApiKeyController, ApiKeyMeController],
  providers: [ApiKeyService],
  exports: [ApiKeyService],
})
export class ApiKeyModule {}
