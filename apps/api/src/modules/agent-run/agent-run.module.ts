import { CoreModule } from "#src/core-module/core.module.js";
import { Module } from "@nestjs/common";

import { AgentSessionModule } from "../agent-session/agent-session.module.js";
import { AgentModule } from "../agent/agent.module.js";

import { AgentRunController } from "./agent-run.controller.js";
import { AgentRunService } from "./agent-run.service.js";

@Module({
  imports: [AgentModule, AgentSessionModule, CoreModule],
  controllers: [AgentRunController],
  providers: [AgentRunService],
  exports: [AgentRunService],
})
export class AgentRunModule {}
