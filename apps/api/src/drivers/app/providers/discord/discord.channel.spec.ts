import { toInboundMessage } from "./discord.channel.js";

import type { GatewayMessageCreateDispatchData } from "discord-api-types/v10";

/** The bot's own user id. */
const BOT = "9999";

/** A direct message to the bot, as the gateway sends it. */
const dm = (fields: Partial<GatewayMessageCreateDispatchData> = {}) =>
  ({
    id: "1111",
    channel_id: "2222",
    content: "hi",
    mentions: [],
    author: { id: "3333", username: "ada", global_name: "Ada", bot: false },
    ...fields,
  }) as GatewayMessageCreateDispatchData;

describe("toInboundMessage", () => {
  it("reads a direct message", () => {
    expect(toInboundMessage(dm(), BOT)).toEqual({
      providerMessageId: "1111",
      chatId: "2222",
      externalUserId: "dc:2222",
      name: "Ada",
      text: "hi",
    });
  });

  it("falls back to the username without a display name", () => {
    expect(
      toInboundMessage(dm({ author: { id: "3333", username: "ada", global_name: null } as never }), BOT)?.name,
    ).toBe("ada");
  });

  it("reads a server message that mentions the bot, scoped to its channel and led by the author's name", () => {
    const mention = { id: BOT, username: "snipet" } as never;
    expect(
      toInboundMessage(dm({ guild_id: "4444", content: "<@9999> hi <@!9999>", mentions: [mention] }), BOT),
    ).toEqual({
      providerMessageId: "1111",
      chatId: "2222",
      externalUserId: "dc:2222",
      name: null,
      text: "Ada: hi",
    });
  });

  it("ignores other server messages, bots (itself included) and messages without text", () => {
    expect(toInboundMessage(dm({ guild_id: "4444" }), BOT)).toBeUndefined();
    const mention = { id: BOT, username: "snipet" } as never;
    expect(toInboundMessage(dm({ guild_id: "4444", content: "<@9999>", mentions: [mention] }), BOT)).toBeUndefined();
    expect(
      toInboundMessage(dm({ author: { id: "5555", username: "bot", global_name: null, bot: true } as never }), BOT),
    ).toBeUndefined();
    expect(toInboundMessage(dm({ content: "" }), BOT)).toBeUndefined();
  });
});
