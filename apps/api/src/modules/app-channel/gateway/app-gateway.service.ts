import { AppContext } from "#src/common/context/app-context.js";
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";

import { AppService } from "../../app/app.service.js";
import { AppChannelService } from "../app-channel.service.js";

import type { AppChannel } from "../../app/app.service.js";

/** How often the open connections are matched to the apps: a new or changed app is connected within this. */
const RECONCILE_INTERVAL_MS = 30_000;
/** How long a connection that failed to open waits before it's tried again, unless the app changes first. */
const RETRY_FAILED_MS = 5 * 60_000;

/** A connection of one app, for the app as it was when opened. */
type Listener = {
  /** The app's updatedAt then: a newer one means its settings changed, and it reconnects. */
  version: number;
  close?: () => Promise<void>;
  /** Set when it failed to open, or failed once open. */
  failedAt?: number;
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const errorStack = (error: unknown) => (error instanceof Error ? error.stack : undefined);

/**
 * Keeps a connection open to the platform of every chat platform app that
 * has no webhook (Discord), and hands its messages to AppChannelService.
 * Runs in one process only (ROLE=gateway, or the API with ROLE=all): two
 * would receive, and answer, every message twice.
 */
@Injectable()
export class AppGatewayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AppGatewayService.name);
  /** By app id. */
  private readonly listeners = new Map<string, Listener>();
  private timer?: NodeJS.Timeout;
  /** Rounds run one after another, so a slow one never overlaps the next. */
  private reconciling = Promise.resolve();

  constructor(
    private readonly appService: AppService,
    private readonly appChannelService: AppChannelService,
  ) {}

  onApplicationBootstrap(): void {
    this.scheduleReconcile();
    // Not unref'd: with ROLE=gateway this timer is what keeps the process up while no app is connected.
    this.timer = setInterval(() => this.scheduleReconcile(), RECONCILE_INTERVAL_MS);
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    this.logger.log(`shutting down, closing the connections of ${this.listeners.size} apps`);
    await this.reconciling;
    await Promise.all([...this.listeners.keys()].map((appId) => this.stop(appId)));
  }

  /** Opens connections for new and changed apps, closes those of deleted and changed ones. */
  async reconcile(): Promise<void> {
    const ctx = AppContext.create("gateway:reconcile").unscoped();
    const channels = new Map((await this.appService.findListening(ctx)).map((channel) => [channel.app.id, channel]));

    for (const [appId, listener] of this.listeners) {
      const channel = channels.get(appId);
      const isCurrent = channel?.app.updatedAt.getTime() === listener.version;
      const shouldRetry = listener.failedAt !== undefined && Date.now() - listener.failedAt >= RETRY_FAILED_MS;
      if (!isCurrent || shouldRetry) await this.stop(appId);
    }
    for (const channel of channels.values()) {
      if (!this.listeners.has(channel.app.id)) await this.start(channel);
    }
  }

  private scheduleReconcile(): void {
    this.reconciling = this.reconciling
      .then(() => this.reconcile())
      .catch((error: unknown) => {
        this.logger.error(`reconciling connections failed: ${errorMessage(error)}`, errorStack(error));
      });
  }

  private async start(channel: AppChannel): Promise<void> {
    const { app, driver, options } = channel;
    const listener: Listener = { version: app.updatedAt.getTime() };
    this.listeners.set(app.id, listener);
    // Before it opens: one that hangs holds every other app's connection back.
    this.logger.log(`app ${app.id} (tenant ${app.tenantId}): connecting to ${app.appKey}`);
    try {
      listener.close = await driver.listen!(
        options,
        (message) => {
          // Not unscoped: the message's context gets the app's tenant from its auth.
          const ctx = AppContext.create(`gateway:${app.id}`);
          this.appChannelService.handle(ctx, channel, message).catch((error: unknown) => {
            this.logger.error(
              `app ${app.id}: handling message ${message.providerMessageId} failed: ${errorMessage(error)}`,
              errorStack(error),
            );
          });
        },
        (error) => {
          // Kept open until the retry: a fatal error has already closed it, a passing one may not have.
          listener.failedAt ??= Date.now();
          this.logger.warn(`app ${app.id}: connection to ${app.appKey} failed, retrying later: ${errorMessage(error)}`);
        },
      );
      this.logger.log(`app ${app.id}: connected to ${app.appKey}`);
    } catch (error) {
      listener.failedAt = Date.now();
      this.logger.warn(`app ${app.id}: connecting to ${app.appKey} failed, retrying later: ${errorMessage(error)}`);
    }
  }

  private async stop(appId: string): Promise<void> {
    const listener = this.listeners.get(appId);
    this.listeners.delete(appId);
    await listener?.close?.().then(
      () => this.logger.log(`app ${appId}: connection closed`),
      (error: unknown) => this.logger.warn(`app ${appId}: closing its connection failed: ${errorMessage(error)}`),
    );
  }
}
