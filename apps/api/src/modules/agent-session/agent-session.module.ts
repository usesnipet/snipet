import { CoreModule } from "#src/core-module/core.module.js";
import { Module } from "@nestjs/common";

import { AgentSessionController } from "./agent-session.controller.js";
import { AgentSessionService } from "./agent-session.service.js";

@Module({
  imports: [CoreModule],
  controllers: [AgentSessionController],
  providers: [AgentSessionService],
  exports: [AgentSessionService],
})
export class AgentSessionModule {}
