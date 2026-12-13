import { Suspense } from "react";
import { Outlet } from "react-router";

import authCover from "@/assets/auth-cover.webp";
import { SnipetLoader } from "@/components/snipet-loader";
import { LoginHub } from "@/features/auth/components/login-hub";

/**
 * Each release gets its own photo of a network found in the real world. To change it, replace
 * assets/auth-cover.webp and this credit. The photo is under the Unsplash License, not the repo's.
 */
const COVER = {
  release: "0.8",
  photographer: "Gatis Vilaks",
  url: "https://unsplash.com/photos/o0FqWbqzX3w",
};

/**
 * The frame of every account page: the form on one side, the release's photo on the other (on top, on small
 * screens). The photo and the logo stay put while the pages, each an AuthShell, change beside them.
 */
export function AuthLayout() {
  return (
    <div className="flex min-h-svh flex-col lg:flex-row">
      <main className="order-last flex flex-1 justify-center px-6 py-10 lg:order-first">
        <div className="flex w-full max-w-sm flex-col">
          {/* At the top rather than above the title, so it doesn't jump between forms of different heights. */}
          <LoginHub className="mb-8 size-12" />
          <div className="flex flex-col lg:my-auto">
            <Suspense fallback={<SnipetLoader size="md" className="py-16" />}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </main>
      {/* The dark fill stands in for the photo while it loads. */}
      <div className="relative h-40 shrink-0 bg-neutral-900 lg:sticky lg:top-0 lg:h-svh lg:w-[54%]">
        <img src={authCover} alt="" className="absolute inset-0 size-full object-cover object-[50%_42%]" />
        <p className="absolute right-3 bottom-3 rounded-md bg-black/60 px-2 py-1 text-xs text-white lg:right-5 lg:bottom-5">
          Snipet {COVER.release}, photo by{" "}
          <a href={COVER.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
            {COVER.photographer}
          </a>
        </p>
      </div>
    </div>
  );
}
