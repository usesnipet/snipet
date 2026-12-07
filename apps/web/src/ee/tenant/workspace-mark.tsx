import stc from "string-to-color";

import { initials, readableTextColor } from "@/lib/avatar-fallback";
import { cn } from "@/lib/utils";

/** A workspace's square monogram, colored from its name so the same workspace looks the same everywhere. */
export function WorkspaceMark({ name, className }: { name: string; className?: string }) {
  const background = stc(name);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-xs font-semibold",
        className,
      )}
      style={{ backgroundColor: background, color: readableTextColor(background) }}
    >
      {initials(name)}
    </span>
  );
}
