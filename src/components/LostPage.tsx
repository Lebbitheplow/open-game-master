"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { AppBrand } from "@/components/AccountMenu";
import { D20Mark } from "@/components/D20Mark";
import { EmptyState, type EmptyArt } from "@/components/EmptyState";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// A page with nothing to show: an address nobody has (not-found.tsx), a page
// that broke (error.tsx), a workshop that is not yours. Drawn in the app's
// own colors, day and night, with a way on; the framework's own page follows
// the computer's scheme and was white on parchment by day.
export function LostPage({
  art = "map",
  title,
  hint,
  back,
  action,
}: {
  art?: EmptyArt;
  title: string;
  hint?: string;
  // Home, unless there is a nearer way back.
  back?: { href: string; label: string };
  // What else could help, beside the way back.
  action?: ReactNode;
}) {
  const t = useT();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col p-4 sm:p-6">
      <AppBrand className="app-brand self-start">
        <D20Mark className="app-brand-book" />
        <span className="app-wordmark">Open Game Master</span>
      </AppBrand>
      <div className="flex flex-1 items-center justify-center py-10">
        <h1 className="sr-only">{title}</h1>
        <EmptyState
          art={art}
          title={title}
          hint={hint}
          className="panel ornate rounded-xl px-8"
          action={
            <span className="flex flex-wrap justify-center gap-2">
              {action}
              <Link href={back?.href ?? "/"} className={action ? ui.btnSecondary : ui.btnPrimary}>
                {back?.label ?? t("Back home")}
              </Link>
            </span>
          }
        />
      </div>
    </main>
  );
}
