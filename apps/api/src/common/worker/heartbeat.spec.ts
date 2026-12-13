import { jest } from "@jest/globals";

import { HEARTBEAT_INTERVAL_MS, withHeartbeat } from "./heartbeat.js";

describe("withHeartbeat", () => {
  afterEach(() => jest.useRealTimers());

  it("beats while the work runs, goes on past a failed beat, and stops when it ends", async () => {
    jest.useFakeTimers();
    const beat = jest.fn(() =>
      beat.mock.calls.length === 1 ? Promise.reject(new Error("db down")) : Promise.resolve(),
    );
    const onError = jest.fn();
    let finish!: (value: string) => void;
    const running = withHeartbeat(beat, () => new Promise<string>((resolve) => (finish = resolve)), onError);
    await jest.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS * 2);
    expect(beat).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);
    finish("done");
    await expect(running).resolves.toBe("done");
    await jest.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS * 2);
    expect(beat).toHaveBeenCalledTimes(2);
  });
});
