import { HubGraph } from "@/components/hub-graph";

import { AuthHub } from "./auth-hub";

import type { CSSProperties, ReactNode } from "react";

/** In light mode the panel is gold, so what the hub draws in gold elsewhere turns to paper. `--ring` is the same gold as `--primary`. */
const PANEL_COLORS = {
  backgroundColor: "light-dark(var(--chart-1), var(--sidebar))",
  "--primary": "light-dark(var(--background), var(--ring))",
} as CSSProperties;

const HUB_CLASS = "size-72 lg:size-[min(42vw,78svh)]";

type AuthShellProps = {
  title: string;
  description?: ReactNode;
  /** What the hub shows: the share of the form filled (0 to 1), an email on its way, or a link that doesn't work. */
  hub?: number | "waiting" | "broken";
  children?: ReactNode;
};

/** The frame of every signed-out page: the form on one side, the Snipet hub following along on the other. */
export function AuthShell({ title, description, hub = 0, children }: AuthShellProps) {
  return (
    <div className="flex min-h-svh flex-col lg:flex-row-reverse">
      <div
        aria-hidden
        style={PANEL_COLORS}
        className="flex h-36 shrink-0 items-center justify-center overflow-hidden lg:sticky lg:top-0 lg:h-svh lg:w-[54%]"
      >
        {typeof hub === "number" ? (
          <AuthHub progress={hub} className={HUB_CLASS} />
        ) : (
          <HubGraph variant={hub === "waiting" ? "missing" : "broken"} className={HUB_CLASS} />
        )}
      </div>
      <main className="flex flex-1 justify-center px-6 py-10 lg:items-center lg:py-12">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl font-semibold tracking-tight text-balance lg:text-4xl">{title}</h1>
          {description && (
            <p className="text-muted-foreground mt-3 text-base text-pretty wrap-break-word">{description}</p>
          )}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
