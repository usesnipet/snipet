/** How often a worker marks the item it holds as still being worked on. */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** An item held without a beat for this long was left by a dead worker: four beats missed. */
export const HEARTBEAT_STALE_SECS = 60;

// ponytail: a worker alive but unable to beat for a minute (database down) loses its item and two workers hold it; add a claim token to the held filters if that ever matters.
/**
 * Runs `work` while `beat` runs every HEARTBEAT_INTERVAL_MS, so other workers
 * can tell a held item from one a dead worker left. A failed beat is
 * reported and the work goes on: the next beat may land.
 */
export async function withHeartbeat<T>(
  beat: () => Promise<unknown>,
  work: () => Promise<T>,
  onError: (error: unknown) => void,
): Promise<T> {
  const timer = setInterval(() => void beat().catch(onError), HEARTBEAT_INTERVAL_MS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
