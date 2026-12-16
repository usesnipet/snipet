import { Module } from "@nestjs/common";

import { AgentRunModule } from "../agent-run/agent-run.module.js";
import { AgentSessionModule } from "../agent-session/agent-session.module.js";
import { AppsModule } from "../app/app.module.js";
import { EndUserModule } from "../end-user/end-user.module.js";

import { AppChannelController } from "./app-channel.controller.js";
import { AppChannelService } from "./app-channel.service.js";

/** Chat platform apps (Telegram, ...): their webhooks, and the runs that answer them. */
@Module({
  imports: [AppsModule, AgentRunModule, AgentSessionModule, EndUserModule],
  controllers: [AppChannelController],
  providers: [AppChannelService],
  exports: [AppChannelService],
})
export class AppChannelModule {}
