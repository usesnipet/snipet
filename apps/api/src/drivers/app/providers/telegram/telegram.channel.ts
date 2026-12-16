import { Driver } from "#src/core/manifest/driver.js";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { splitText } from "../../../shared/split-text.js";

import type { ChannelDriver, ChannelWebhook, InboundMessage } from "#src/core/app/driver.js";

const API_URL = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 15_000;
/** Longest text one Telegram message holds. */
const TELEGRAM_MESSAGE_LIMIT = 4096;
const SECRET_HEADER = "x-telegram-bot-api-secret-token";

const optionsSchema = z.strictObject({
  botToken: z.string().regex(/^\d+:[\w-]+$/, "must be a bot token from @BotFather, like 123456:ABC-DEF..."),
});
type TelegramOptions = z.infer<typeof optionsSchema>;

/** The parts of an Update read here; anything else is ignored. */
const updateSchema = z.object({
  message: z
    .object({
      message_id: z.number(),
      chat: z.object({ id: z.number(), type: z.string() }),
      from: z
        .object({ id: z.number(), first_name: z.string().optional(), last_name: z.string().optional() })
        .optional(),
      text: z.string().optional(),
    })
    .optional(),
});

/** Telegram bots over the Bot API, with a webhook. */
export class TelegramChannelDriver extends Driver(optionsSchema) implements ChannelDriver<TelegramOptions> {
  readonly key = "telegram";

  async connect(options: TelegramOptions, webhook: ChannelWebhook | undefined): Promise<void> {
    if (!webhook) throw new Error("Telegram needs a webhook");
    await this.call(options, "setWebhook", {
      url: webhook.url,
      secret_token: webhook.secret,
      allowed_updates: ["message"],
    });
  }

  async disconnect(options: TelegramOptions): Promise<void> {
    await this.call(options, "deleteWebhook", {});
  }

  verify(headers: Record<string, string | string[] | undefined>, secret: string): boolean {
    const sent = headers[SECRET_HEADER];
    if (typeof sent !== "string") return false;
    const [a, b] = [Buffer.from(sent), Buffer.from(secret)];
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Text messages of private chats; groups, edits, media and service messages are left out for now. */
  parse(body: unknown): InboundMessage[] {
    const update = updateSchema.safeParse(body);
    const message = update.data?.message;
    if (!update.success || !message?.text || !message.from || message.chat.type !== "private") return [];
    const name = [message.from.first_name, message.from.last_name].filter(Boolean).join(" ");
    return [
      {
        // With the chat: a message_id alone is only unique within it.
        providerMessageId: `${message.chat.id}:${message.message_id}`,
        chatId: String(message.chat.id),
        externalUserId: `tg:${message.from.id}`,
        name: name || null,
        text: message.text,
      },
    ];
  }

  async send(chatId: string, text: string, options: TelegramOptions, replyTo?: string): Promise<void> {
    const quote = replyTo && {
      reply_parameters: { message_id: Number(replyTo.split(":").at(-1)), allow_sending_without_reply: true },
    };
    for (const [i, chunk] of splitText(text, TELEGRAM_MESSAGE_LIMIT).entries()) {
      await this.call(options, "sendMessage", { chat_id: chatId, text: chunk, ...(i === 0 && quote) });
    }
  }

  /** Calls a Bot API method; errors carry Telegram's description, never the URL, which holds the token. */
  private async call(options: TelegramOptions, method: string, body: object): Promise<void> {
    const response = await fetch(`${API_URL}/bot${options.botToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw new Error(`Telegram ${method} failed: ${error instanceof Error ? error.name : "network error"}`);
    });
    const reply = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!reply.ok) throw new Error(`Telegram ${method} failed: ${reply.description ?? `HTTP ${response.status}`}`);
  }
}
