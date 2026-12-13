import { useLocation } from "react-router";

import { cn } from "@/lib/utils";
import { ROUTES } from "@/routes";

import type { ReactNode } from "react";

type AuthShellProps = {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
};

/**
 * One step of an account page, inside AuthLayout. Each new step slides in: sign-in, where the others
 * start from and return to, from the left, and the rest from the right.
 */
export function AuthShell({ title, description, children }: AuthShellProps) {
  const { pathname } = useLocation();

  return (
    <div
      // A page's own steps (the form, then "Check your email") share this component; the key replays the slide.
      key={title}
      className={cn(
        "animate-in fade-in duration-300 ease-out motion-reduce:animate-none",
        pathname === ROUTES.login ? "slide-in-from-left-6" : "slide-in-from-right-6",
      )}
    >
      <h1 className="text-3xl font-semibold tracking-tight text-balance lg:text-4xl">{title}</h1>
      {description && <p className="text-muted-foreground mt-3 text-base text-pretty wrap-break-word">{description}</p>}
      <div className="mt-8">{children}</div>
    </div>
  );
}
