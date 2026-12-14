import type { BaseDriver } from "#src/core/manifest/driver.js";

/** A platform's message as core needs it, before it becomes the run's user AgentMessage. */
export interface InboundMessage {
  /** The platform's id of the message, unique per app: a redelivered copy repeats it. */
  providerMessageId: string;
  /** Where to send the reply. */
  chatId: string;
  /** Who wrote, prefixed by platform (`tg:123`) so two platforms' ids never collide. */
  externalUserId: string;
  name: string | null;
  text: string;
}

/** Translates one chat platform's messages; sessions, runs and replies are core's. */
export interface ChannelDriver<Opts = unknown> extends BaseDriver<Opts> {
  /** Registers `webhookUrl` with the platform, which must send `secret` back on each call. */
  connect(webhookUrl: string, secret: string, options: Opts): Promise<void>;
  disconnect(options: Opts): Promise<void>;
  /** Whether the webhook call really came from the platform. */
  verify(headers: Record<string, string | string[] | undefined>, secret: string, options: Opts): boolean;
  /** The platform's payload as messages; empty for updates to ignore. */
  parse(body: unknown, options: Opts): InboundMessage[];
  /** Sends text to a chat, formatted for the platform and split to its length limit. */
  send(chatId: string, text: string, options: Opts): Promise<void>;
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
