import { TelegramChannelDriver } from "./telegram.channel.js";

const driver = new TelegramChannelDriver();

/** A private-chat text update, as Telegram posts it. */
const update = (fields: Record<string, unknown> = {}) => ({
  update_id: 7,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: 42, type: "private" },
    from: { id: 99, is_bot: false, first_name: "Ada", last_name: "Lovelace" },
    text: "hi",
    ...fields,
  },
});

describe("TelegramChannelDriver", () => {
  it("reads a private text message", () => {
    expect(driver.parse(update())).toEqual([
      { providerMessageId: "42:1", chatId: "42", externalUserId: "tg:99", name: "Ada Lovelace", text: "hi" },
    ]);
  });

  it("ignores groups, messages without text and other updates", () => {
    expect(driver.parse(update({ chat: { id: -1, type: "group" } }))).toEqual([]);
    expect(driver.parse(update({ text: undefined }))).toEqual([]);
    expect(driver.parse({ update_id: 8, edited_message: {} })).toEqual([]);
    expect(driver.parse("garbage")).toEqual([]);
  });

  it("accepts only the secret it was given", () => {
    expect(driver.verify({ "x-telegram-bot-api-secret-token": "s3cret" }, "s3cret")).toBe(true);
    expect(driver.verify({ "x-telegram-bot-api-secret-token": "nope" }, "s3cret")).toBe(false);
    expect(driver.verify({}, "s3cret")).toBe(false);
  });

  it("quotes the message in the reply's first part only", async () => {
    const bodies: unknown[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (_url, init) => {
      bodies.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json({ ok: true }));
    };
    const long = "a".repeat(4096);
    await driver.send("42", `${long} b`, { botToken: "1:a" }, "42:1").finally(() => (globalThis.fetch = realFetch));
    expect(bodies).toEqual([
      { chat_id: "42", text: long, reply_parameters: { message_id: 1, allow_sending_without_reply: true } },
      { chat_id: "42", text: "b" },
    ]);
  });

  it("refuses a token that isn't a bot token", () => {
    expect(() => driver.validateOptions({ botToken: "not a token" })).toThrow("invalid driver options");
  });
});
