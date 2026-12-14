import { Driver } from "#src/core/manifest/driver.js";
import { REST } from "@discordjs/rest";
import { WebSocketManager, WebSocketShardEvents } from "@discordjs/ws";
import { GatewayDispatchEvents, GatewayIntentBits, Routes } from "discord-api-types/v10";
import { z } from "zod";

import { splitText } from "../../../shared/split-text.js";

import type { ChannelDriver, InboundMessage } from "#src/core/app/driver.js";
import type { GatewayMessageCreateDispatchData } from "discord-api-types/v10";

/** Longest text one Discord message holds. */
const DISCORD_MESSAGE_LIMIT = 2000;

const optionsSchema = z.strictObject({
  botToken: z.string().min(1),
});
type DiscordOptions = z.infer<typeof optionsSchema>;

/**
 * A direct message to the bot as an InboundMessage; undefined for anything
 * else: server messages, other bots (the bot itself included), no text.
 */
export function toInboundMessage(data: GatewayMessageCreateDispatchData): InboundMessage | undefined {
  if (data.guild_id || data.author.bot || !data.content) return undefined;
  return {
    providerMessageId: data.id,
    chatId: data.channel_id,
    externalUserId: `dc:${data.author.id}`,
    name: data.author.global_name ?? data.author.username,
    text: data.content,
  };
}

/**
 * Discord bots over the Gateway: Discord has no webhook for chat messages,
 * so the gateway process keeps a connection open per bot. Direct messages
 * only, which need no privileged intent.
 */
export class DiscordChannelDriver extends Driver(optionsSchema) implements ChannelDriver<DiscordOptions> {
  readonly key = "discord";

  /** Only checks the token: the gateway process opens the connection. */
  async connect({ botToken }: DiscordOptions): Promise<void> {
    await this.rest(botToken)
      .get(Routes.user())
      .catch((error: unknown) => {
        throw new Error(`Discord refused the bot token: ${error instanceof Error ? error.message : String(error)}`);
      });
  }

  async listen(
    { botToken }: DiscordOptions,
    onMessage: (message: InboundMessage) => void,
  ): Promise<() => Promise<void>> {
    const manager = new WebSocketManager({
      token: botToken,
      intents: GatewayIntentBits.DirectMessages,
      rest: this.rest(botToken),
    });
    manager.on(WebSocketShardEvents.Dispatch, (payload) => {
      if (payload.t !== GatewayDispatchEvents.MessageCreate) return;
      const message = toInboundMessage(payload.d);
      if (message) onMessage(message);
    });
    await manager.connect();
    return async () => {
      await manager.destroy();
    };
  }

  async send(chatId: string, text: string, { botToken }: DiscordOptions): Promise<void> {
    const rest = this.rest(botToken);
    for (const content of splitText(text, DISCORD_MESSAGE_LIMIT)) {
      await rest.post(Routes.channelMessages(chatId), { body: { content } });
    }
  }

  private rest(botToken: string): REST {
    return new REST().setToken(botToken);
  }
}
