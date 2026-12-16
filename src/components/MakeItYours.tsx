"use client";

import { Hammer } from "lucide-react";
import { createContext, useContext, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { copyHref, copyKindOf, newestWorkshop } from "@/lib/workshop/copy-link-logic";
import { navigateTo } from "@/lib/navigation";
import { shellHost } from "@/lib/shell-host";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// Under an entry's write-up, the way to a copy of it that the reader can
// change: the workshop opens on that copy, unsaved, in the editor for its
// kind. A link and not a button that asks first, because a tab opened after
// a wait is one the browser blocks.

type Entry = { kind: string; slug: string; name: string };

// Whether an info dialog offers it. Only where leaving loses nothing: not in
// the character builder or the workshop's own editors, whose half-filled
// form the copy would replace, and not to a player at somebody else's table,
// where a copy on their own shelf would not count.
const CopyOffer = createContext(false);
export function OfferCopies({ when = true, children }: { when?: boolean; children: ReactNode }) {
  return <CopyOffer.Provider value={when}>{children}</CopyOffer.Provider>;
}
export const useCopyOffer = () => useContext(CopyOffer);

export function MakeItYours({ entry, newTab = false }: { entry: Entry; newTab?: boolean }) {
  const t = useT();
  const kind = copyKindOf(entry.kind);
  const [workshop, setWorkshop] = useState<{ id: string | null } | null>(null);
  useEffect(() => {
    if (!kind) return;
    let live = true;
    void fetch("/api/workshops")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { workshops?: Array<{ id: string; updatedAt?: string }> } | null) => {
        if (live && body) setWorkshop({ id: newestWorkshop(body.workshops ?? []) });
      })
      // Not reached: no button, rather than one that leads nowhere.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [kind]);
  if (!kind || !workshop) {
    return null;
  }
  const href = workshop.id ? copyHref(workshop.id, { kind, slug: entry.slug, name: entry.name }) : "/workshop";
  // The apps' pages are the app's own: a new tab there opens the app's
  // address (src/app/campaigns/[campaignId]/GiveStats.tsx), so it goes in
  // place and Back returns.
  const inApp = Boolean(shellHost()?.navigation);
  const inPlace = inApp || !newTab;
  return (
    <p className="live-in flex flex-wrap items-center gap-2 border-t border-stone-800 pt-3 text-xs text-stone-500" data-testid="make-it-yours">
      <a
        href={href}
        {...(inPlace
          ? {
              onClick: (event: MouseEvent<HTMLAnchorElement>) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                navigateTo(href);
              },
            }
          : { target: "_blank", rel: "noopener" })}
        className={cn(ui.btnSmall, "min-h-10 gap-1.5")}
      >
        <Hammer className="size-3.5" aria-hidden="true" />
        {workshop.id ? t("Make it yours") : t("Make a workshop first")}
        {inPlace ? null : <span className="sr-only"> {t("(opens the workshop in a new tab)")}</span>}
      </a>
      <span className="min-w-0 flex-1 basis-40">
        {workshop.id ? t("Opens a copy in your workshop to change as you like. The original stays as it is.") : t("Your own versions of things live in a workshop.")}
      </span>
    </p>
  );
}
