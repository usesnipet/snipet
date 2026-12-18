import { jest } from "@jest/globals";

import { AppGatewayService } from "./app-gateway.service.js";

import type { ChannelDriver, InboundMessage } from "#src/core/app/driver.js";
import type { AppEntity } from "../../app/app.entity.js";
import type { AppChannel, AppService } from "../../app/app.service.js";
import type { AppChannelService } from "../app-channel.service.js";

/** A driver whose connections are recorded; `failing` makes listen reject. */
function fakeDriver() {
  const opened: string[] = [];
  const closed: string[] = [];
  const deliver = new Map<string, (message: InboundMessage) => void>();
  const fail = new Map<string, (error: Error) => void>();
  let failing = false;
  const driver = {
    key: "fake",
    listen: (
      options: { name: string },
      onMessage: (message: InboundMessage) => void,
      onError: (error: Error) => void,
    ) => {
      if (failing) return Promise.reject(new Error("bad token"));
      opened.push(options.name);
      deliver.set(options.name, onMessage);
      fail.set(options.name, onError);
      return Promise.resolve(() => {
        closed.push(options.name);
        return Promise.resolve();
      });
    },
  } as unknown as ChannelDriver;
  return { driver, opened, closed, deliver, fail, setFailing: (value: boolean) => (failing = value) };
}

const channelOf = (driver: ChannelDriver, id: string, updatedAt = 1): AppChannel => ({
  app: { id, appKey: "fake", updatedAt: new Date(updatedAt) } as AppEntity,
  driver,
  options: { name: `${id}@${updatedAt}` },
});

function setup() {
  const fake = fakeDriver();
  let channels: AppChannel[] = [];
  const handled: InboundMessage[] = [];
  const appService = { findListening: () => Promise.resolve(channels) } as unknown as AppService;
  const appChannelService = {
    handle: (_ctx: unknown, _channel: AppChannel, message: InboundMessage) => {
      handled.push(message);
      return Promise.resolve();
    },
  } as unknown as AppChannelService;
  const service = new AppGatewayService(appService, appChannelService);
  return { service, fake, handled, setChannels: (next: AppChannel[]) => (channels = next) };
}

describe("AppGatewayService.reconcile", () => {
  it("connects new apps once, and hands their messages on", async () => {
    const { service, fake, handled, setChannels } = setup();
    setChannels([channelOf(fake.driver, "a")]);

    await service.reconcile();
    await service.reconcile();
    fake.deliver.get("a@1")!({ providerMessageId: "1", chatId: "c", externalUserId: "dc:1", name: null, text: "hi" });

    expect(fake.opened).toEqual(["a@1"]);
    expect(handled.map((message) => message.text)).toEqual(["hi"]);
  });

  it("reconnects a changed app and disconnects a deleted one", async () => {
    const { service, fake, setChannels } = setup();
    setChannels([channelOf(fake.driver, "a"), channelOf(fake.driver, "b")]);
    await service.reconcile();

    setChannels([channelOf(fake.driver, "a", 2)]);
    await service.reconcile();

    expect(fake.closed.sort()).toEqual(["a@1", "b@1"]);
    expect(fake.opened).toEqual(["a@1", "b@1", "a@2"]);
  });

  it("waits before retrying a connection that failed, unless the app changes", async () => {
    const { service, fake, setChannels } = setup();
    setChannels([channelOf(fake.driver, "a")]);
    fake.setFailing(true);
    await service.reconcile();
    fake.setFailing(false);

    await service.reconcile();
    expect(fake.opened).toEqual([]);

    setChannels([channelOf(fake.driver, "a", 2)]);
    await service.reconcile();
    expect(fake.opened).toEqual(["a@2"]);
  });

  it("reopens a connection that failed once open, after the retry wait", async () => {
    const { service, fake, setChannels } = setup();
    setChannels([channelOf(fake.driver, "a")]);
    await service.reconcile();

    fake.fail.get("a@1")!(new Error("Authentication failed"));
    await service.reconcile();
    expect(fake.opened).toEqual(["a@1"]);

    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 5 * 60_000);
    await service.reconcile();
    jest.restoreAllMocks();

    expect(fake.closed).toEqual(["a@1"]);
    expect(fake.opened).toEqual(["a@1", "a@1"]);
  });

  it("closes every connection on shutdown", async () => {
    const { service, fake, setChannels } = setup();
    setChannels([channelOf(fake.driver, "a")]);
    await service.reconcile();

    await service.onApplicationShutdown();

    expect(fake.closed).toEqual(["a@1"]);
  });
});
