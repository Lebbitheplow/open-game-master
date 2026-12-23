"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { shellHost, type ShellHost } from "@/lib/shell-host";

// Its own file, apart from the account menu: the lost pages (LostPage.tsx)
// wear the mark too, and the root layout ships not-found.tsx and error.tsx
// with every route. From AccountMenu.tsx they brought the help and about
// dialogs and the feat tables along, 25 to 90 KiB of gzip on every page.

// window.odmShell is set once before any page script runs and never changes.
const subscribeNever = () => () => {};

// The book tile and wordmark at the top of a page. In a browser it leads
// to this server's home; inside the desktop or Android app it leads to the
// app's own home screen, because that is what the same mark does on every
// screen of the app, and a mark that does one thing here and nothing there
// is the first thing a newcomer trips over.
export function AppBrand({
  children,
  className,
}: {
  // The tile and wordmark, laid out by the caller.
  children: ReactNode;
  className?: string;
}) {
  const shell = useSyncExternalStore<ShellHost | null>(subscribeNever, shellHost, () => null);
  const t = useT();
  const classes = cn(
    "flex min-w-0 items-center gap-2.5 rounded-md text-left outline-none transition-colors hover:text-amber-200 focus-visible:text-amber-200",
    className,
  );
  if (shell) {
    return (
      <Tooltip content={t("Back to the app's home screen")} side="bottom">
        <button type="button" onClick={() => shell.showServers()} aria-label={t("App home")} className={classes}>
          {children}
        </button>
      </Tooltip>
    );
  }
  return (
    <Link href="/" className={classes}>
      {children}
    </Link>
  );
}
