"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ExtrudedTitle } from "@/components/ui/GoldTitle";
import { realmArrival } from "@/lib/realms/realm-screen-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import type { CampaignLocation } from "@/app/campaigns/[campaignId]/useCampaignStream";

// "You arrive in the Ashlands" (issue 1352): a short card when the party's
// place is in another realm than it was, in the title card's metal and rules
// (SceneTitle.tsx) but small, under the header, and dismissable, because it
// lands mid-scene while someone may be typing. It reads the realm's name
// through GET /realms, so a player never learns the name of a realm the
// table has not discovered. A single-realm table never changes realm, so it
// never sees one; the table opening is not an arrival.

const HOLD_MS = 6_000;
const LEAVE_MS = 260;

export function RealmArrival({
  campaignId,
  locations,
  realmsVersion,
}: {
  campaignId: string;
  locations: CampaignLocation[];
  realmsVersion: number;
}) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "realms");
  const standing = locations.find((location) => location.isCurrent)?.realmId;
  // The realm last read, and the card it raised: kept while rendering, the
  // way React keeps a value from the previous render, so no effect has to
  // copy props into state.
  const [seen, setSeen] = useState<{ remembered: string | undefined; card: { realmId: string; n: number } | null }>({ remembered: undefined, card: null });
  const step = realmArrival(seen.remembered, offered ? standing : undefined);
  if (step.remembered !== seen.remembered) {
    setSeen({
      remembered: step.remembered,
      card: step.arrived === null ? seen.card : { realmId: step.arrived, n: (seen.card?.n ?? 0) + 1 },
    });
  }
  const card = seen.card;
  const [named, setNamed] = useState<{ n: number; name: string } | null>(null);
  const [leaving, setLeaving] = useState<number | null>(null);

  // The realm's name as this seat may read it; asked again when the realms
  // change, since the arrival is what tells the players the realm exists.
  useEffect(() => {
    if (!card || named?.n === card.n) {
      return;
    }
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/realms`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { realms?: Array<{ id: string; name: string }> } | null) => {
        const realm = payload?.realms?.find((entry) => entry.id === card.realmId);
        if (!cancelled && realm) {
          setNamed({ n: card.n, name: realmLabel(t, realm) });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId, card, named, realmsVersion, t]);

  const shown = card && named?.n === card.n && leaving !== card.n ? card.n : null;
  // Under the session header, whatever its height, as a break's banner sits
  // (TableBreakBanner.tsx): over it, the card hid the header's own buttons.
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (shown === null) {
      return;
    }
    const header = document.querySelector<HTMLElement>(".session-header");
    if (!header) {
      return;
    }
    const place = () => setTop(Math.round(header.getBoundingClientRect().bottom) + 8);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(header);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [shown]);
  // Held long enough to read, then it goes on its own.
  useEffect(() => {
    if (shown === null) {
      return;
    }
    const timer = window.setTimeout(() => setLeaving(shown), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  const [gone, setGone] = useState<number | null>(null);
  useEffect(() => {
    if (leaving === null) {
      return;
    }
    const timer = window.setTimeout(() => setGone(leaving), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  if (!card || named?.n !== card.n || gone === card.n) {
    return null;
  }
  const home = card.realmId === "" && named.name === realmLabel(t, { id: "", name: "" });
  return (
    <div className={cn("pointer-events-none fixed inset-x-0 z-[65] flex justify-center px-4", top === null && "top-16")} style={top === null ? undefined : { top }}>
      <div
        role="status"
        aria-live="polite"
        data-testid="realm-arrival"
        data-tone="dawn"
        className={cn(
          "announce pointer-events-auto relative max-w-md rounded-xl border border-amber-500/30 bg-[rgba(10,8,23,0.9)] px-10 py-3 text-center shadow-elev-2",
          leaving === card.n ? "reveal-leave" : "reveal-banner",
        )}
      >
        <div className="announce-rules" aria-hidden="true">
          <span className="announce-rule" />
          <span className="announce-diamond" />
          <span className="announce-rule announce-rule-end" />
        </div>
        <p className="announce-sub font-display text-[11px]">{home ? t("You return to") : t("You arrive in")}</p>
        <ExtrudedTitle tone="dawn" as="p" className="mt-1 text-2xl sm:text-3xl">
          {named.name}
        </ExtrudedTitle>
        <button
          type="button"
          aria-label={t("Dismiss")}
          onClick={() => setLeaving(card.n)}
          className="pk-tap absolute right-1 top-1 flex items-center justify-center rounded-md p-2 text-stone-400 hover:bg-stone-800 hover:text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
