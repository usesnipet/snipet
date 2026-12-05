import { cn } from "@/lib/utils";

import type { IndexHealth } from "../lib/status";

const SEGMENTS = [
  { key: "indexed", label: "ready", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  { key: "inProgress", label: "indexing", bar: "bg-amber-500 animate-pulse", dot: "bg-amber-500" },
  { key: "failed", label: "failed", bar: "bg-destructive", dot: "bg-destructive" },
] as const;

/**
 * How much of a base can be searched: one bar split into ready, indexing and
 * failed documents. The segments ease to their new widths as the worker runs,
 * which is how progress shows up without a page refresh.
 */
export function IndexHealthBar({
  health,
  isPaused = false,
  className,
}: {
  health: IndexHealth;
  /** The base's indexing is paused: the waiting documents don't move, so their segment doesn't pulse. */
  isPaused?: boolean;
  className?: string;
}) {
  const { total } = health;
  return (
    <div
      role="img"
      aria-label={`${health.indexed} of ${total} documents ready, ${health.inProgress} indexing, ${health.failed} failed`}
      className={cn("bg-muted flex h-1.5 w-full gap-px overflow-hidden rounded-full", className)}
    >
      {total > 0 &&
        SEGMENTS.map(({ key, bar }) =>
          health[key] ? (
            <span
              key={key}
              className={cn(
                "h-full transition-[width] duration-700 ease-out motion-reduce:transition-none",
                bar,
                isPaused && "animate-none",
              )}
              style={{ width: `${(health[key] / total) * 100}%` }}
            />
          ) : null,
        )}
    </div>
  );
}

/** The bar's numbers in words; groups with no documents are left out. */
export function IndexHealthLegend({
  health,
  isPaused = false,
  className,
}: {
  health: IndexHealth;
  isPaused?: boolean;
  className?: string;
}) {
  if (health.total === 0) return <p className={cn("text-muted-foreground text-xs", className)}>No documents yet</p>;
  return (
    <ul className={cn("text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs", className)}>
      {SEGMENTS.map(({ key, label, dot }) =>
        health[key] ? (
          <li key={key} className="flex items-center gap-1.5">
            <span className={cn("size-1.5 rounded-full", dot)} />
            <span className="tabular-nums">{health[key]}</span>{" "}
            {isPaused && key === "inProgress" ? "waiting, paused" : label}
          </li>
        ) : null,
      )}
    </ul>
  );
}
