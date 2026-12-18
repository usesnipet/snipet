import type { BaseDriver } from "#src/core/manifest/driver.js";

/** A platform's message as core needs it, before it becomes the run's user AgentMessage. */
export interface InboundMessage {
  /** The platform's id of the message, unique per app: a redelivered copy repeats it. */
  providerMessageId: string;
  /** The platform's chat it was written in, whose conversation it continues and where the reply goes. */
  chatId: string;
  /** Who wrote, and whose memory it uses, prefixed by platform (`tg:123`) so two platforms' ids never collide. */
  externalUserId: string;
  name: string | null;
  text: string;
}

/** Where a webhook platform posts its messages, and the secret it must send back on each call. */
export interface ChannelWebhook {
  url: string;
  secret: string;
}

/**
 * Translates one chat platform's messages; sessions, runs and replies are
 * core's. A platform delivers messages one of two ways: posting them to a
 * webhook (verify + parse) or over a connection Snipet keeps open (listen,
 * run only by the gateway process).
 */
export interface ChannelDriver<Opts = unknown> extends BaseDriver<Opts> {
  /**
   * Readies the platform for the app when it's saved, so bad settings fail
   * the save: registers the webhook (Telegram setWebhook), or only checks the
   * credentials for a listening driver, which gets no webhook.
   */
  connect?(options: Opts, webhook: ChannelWebhook | undefined): Promise<void>;
  /** Undoes connect when the app is deleted. */
  disconnect?(options: Opts): Promise<void>;
  /** Whether the webhook call really came from the platform. */
  verify?(headers: Record<string, string | string[] | undefined>, secret: string, options: Opts): boolean;
  /** The webhook payload as messages; empty for updates to ignore. */
  parse?(body: unknown, options: Opts): InboundMessage[];
  /**
   * Opens the platform's connection and calls `onMessage` per message until
   * the returned function closes it. Rejects when it can't open (a bad token);
   * calls `onError` when it fails once open (the token revoked), so the
   * caller can close it and try again later.
   */
  listen?(
    options: Opts,
    onMessage: (message: InboundMessage) => void,
    onError: (error: Error) => void,
  ): Promise<() => Promise<void>>;
  /**
   * Sends text to a chat, formatted for the platform and split to its length
   * limit, quoting the message `replyTo` (a providerMessageId) when the
   * platform can. A message deleted meanwhile doesn't keep the text from going.
   */
  send(chatId: string, text: string, options: Opts, replyTo?: string): Promise<void>;
}

/** Lets end users call Snipet's API directly with app tokens, and says from where. */
export interface ClientDriver<Opts = unknown> extends BaseDriver<Opts> {
  /** Whether a request from `origin` may use the app; undefined when it isn't from a browser. */
  allowsOrigin(origin: string | undefined, options: Opts): boolean;
  /** Whether end users may get tokens without the app's backend issuing them. */
  allowsAnonymous(options: Opts): boolean;
}

/** Driver per capability, keyed by the manifest field that names it. */
export type AppDrivers = {
  channel: ChannelDriver;
  client: ClientDriver;
};
