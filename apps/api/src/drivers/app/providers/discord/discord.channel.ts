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
 * A message for the bot as an InboundMessage: a direct message, or a server
 * message that mentions the bot (its mention taken out of the text).
 * The channel is the end user, so everyone in it shares one conversation and
 * memory; a server message starts with its author's name to tell them apart.
 * Undefined for anything else: other server messages, bots (the bot itself
 * included), no text.
 */
export function toInboundMessage(data: GatewayMessageCreateDispatchData, botId: string): InboundMessage | undefined {
  if (data.author.bot) return undefined;
  const isMentioned = data.mentions.some((user) => user.id === botId);
  if (data.guild_id && !isMentioned) return undefined;
  // <@id>, or <@!id> from older clients.
  const text = data.content.replaceAll(new RegExp(`<@!?${botId}>`, "g"), " ").trim();
  if (!text) return undefined;
  const authorName = data.author.global_name ?? data.author.username;
  return {
    providerMessageId: data.id,
    chatId: data.channel_id,
    externalUserId: `dc:${data.channel_id}`,
    // A server channel has no single user to name.
    name: data.guild_id ? null : authorName,
    text: data.guild_id ? `${authorName}: ${text}` : text,
  };
}

/**
 * Discord bots over the Gateway: Discord has no webhook for chat messages,
 * so the gateway process keeps a connection open per bot. It answers direct
 * messages and server messages that mention it: Discord sends the text of
 * those without the privileged Message Content intent.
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
      intents: GatewayIntentBits.DirectMessages | GatewayIntentBits.GuildMessages,
      rest: this.rest(botToken),
    });
    // Set by READY, which comes before any message.
    let botId = "";
    manager.on(WebSocketShardEvents.Dispatch, (payload) => {
      if (payload.t === GatewayDispatchEvents.Ready) botId = payload.d.user.id;
      if (payload.t !== GatewayDispatchEvents.MessageCreate || !botId) return;
      const message = toInboundMessage(payload.d, botId);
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
      // No pings from the agent's text: an "@everyone" in a reply stays plain text.
      await rest.post(Routes.channelMessages(chatId), { body: { content, allowed_mentions: { parse: [] } } });
    }
  }

  private rest(botToken: string): REST {
    return new REST().setToken(botToken);
  }
}
