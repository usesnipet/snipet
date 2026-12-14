import { Public } from "#src/common/decorators/auth.decorator.js";
import { Body, Controller, Headers, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Ctx } from "@snipet/server-common";

import { AppChannelService } from "./app-channel.service.js";

import type { AppContext } from "#src/common/context/app-context.js";

@Controller("apps")
export class AppChannelController {
  constructor(private readonly appChannelService: AppChannelService) {}

  /**
   * Chat platforms post their messages here; the app's channel driver checks
   * the call is theirs. Not rate limited by IP: one platform's servers call
   * for every bot on it.
   */
  @Public()
  @SkipThrottle({ global: true })
  @Post(":id/webhook")
  @HttpCode(200)
  async webhook(
    @Ctx() ctx: AppContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: unknown,
  ): Promise<void> {
    await this.appChannelService.receive(ctx, id, headers, body);
  }
}
