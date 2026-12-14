import { Driver } from "#src/core/manifest/driver.js";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { ChannelDriver, InboundMessage } from "#src/core/app/driver.js";

const API_URL = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 15_000;
/** Longest text one Telegram message holds. */
export const TELEGRAM_MESSAGE_LIMIT = 4096;
const SECRET_HEADER = "x-telegram-bot-api-secret-token";

const optionsSchema = z.strictObject({
  botToken: z.string().regex(/^\d+:[\w-]+$/, "must be a bot token from @BotFather, like 123456:ABC-DEF..."),
});
type TelegramOptions = z.infer<typeof optionsSchema>;

/** The parts of an Update read here; anything else is ignored. */
const updateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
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

  async connect(webhookUrl: string, secret: string, options: TelegramOptions): Promise<void> {
    await this.call(options, "setWebhook", { url: webhookUrl, secret_token: secret, allowed_updates: ["message"] });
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
        providerMessageId: String(update.data.update_id),
        chatId: String(message.chat.id),
        externalUserId: `tg:${message.from.id}`,
        name: name || null,
        text: message.text,
      },
    ];
  }

  async send(chatId: string, text: string, options: TelegramOptions): Promise<void> {
    for (const chunk of splitText(text, TELEGRAM_MESSAGE_LIMIT)) {
      await this.call(options, "sendMessage", { chat_id: chatId, text: chunk });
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

/**
 * `text` in pieces of at most `limit` chars, cut at the last paragraph break,
 * else line break, else space before the limit; a word longer than the limit
 * is cut where it reaches it.
 */
export function splitText(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const cut = [window.lastIndexOf("\n\n"), window.lastIndexOf("\n"), window.lastIndexOf(" ")].find((i) => i > 0);
    const end = cut ?? limit;
    chunks.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
