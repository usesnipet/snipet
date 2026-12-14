import { toInboundMessage } from "./discord.channel.js";

import type { GatewayMessageCreateDispatchData } from "discord-api-types/v10";

/** A direct message to the bot, as the gateway sends it. */
const dm = (fields: Partial<GatewayMessageCreateDispatchData> = {}) =>
  ({
    id: "1111",
    channel_id: "2222",
    content: "hi",
    author: { id: "3333", username: "ada", global_name: "Ada", bot: false },
    ...fields,
  }) as GatewayMessageCreateDispatchData;

describe("toInboundMessage", () => {
  it("reads a direct message", () => {
    expect(toInboundMessage(dm())).toEqual({
      providerMessageId: "1111",
      chatId: "2222",
      externalUserId: "dc:3333",
      name: "Ada",
      text: "hi",
    });
  });

  it("falls back to the username without a display name", () => {
    expect(toInboundMessage(dm({ author: { id: "3333", username: "ada", global_name: null } as never }))?.name).toBe(
      "ada",
    );
  });

  it("ignores server messages, bots (itself included) and messages without text", () => {
    expect(toInboundMessage(dm({ guild_id: "4444" }))).toBeUndefined();
    expect(
      toInboundMessage(dm({ author: { id: "5555", username: "bot", global_name: null, bot: true } as never })),
    ).toBeUndefined();
    expect(toInboundMessage(dm({ content: "" }))).toBeUndefined();
  });
});
