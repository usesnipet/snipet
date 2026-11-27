import { setTimeout } from "node:timers/promises";

/**
 * Runs `round` until `signal` aborts: back to back while it returns true
 * (more work may be waiting), `intervalMs` apart otherwise. A round that
 * throws is reported and retried after the interval, so an outage never stops
 * the loop.
 */
export async function poll(
  signal: AbortSignal,
  intervalMs: number,
  round: () => Promise<boolean>,
  onError: (error: unknown) => void,
): Promise<void> {
  while (!signal.aborted) {
    let hasMore = false;
    try {
      hasMore = await round();
    } catch (error) {
      onError(error);
    }
    if (!hasMore) await setTimeout(intervalMs, undefined, { signal }).catch(() => {});
  }
}
