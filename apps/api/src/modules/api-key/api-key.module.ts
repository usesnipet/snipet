import { Module } from "@nestjs/common";

import { ApiKeyController, ApiKeyMeController } from "./api-key.controller.js";
import { ApiKeyService } from "./api-key.service.js";

@Module({
  controllers: [ApiKeyController, ApiKeyMeController],
  providers: [ApiKeyService],
  exports: [ApiKeyService],
})
export class ApiKeyModule {}
