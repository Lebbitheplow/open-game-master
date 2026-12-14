"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { TokenFace } from "@/app/campaigns/[campaignId]/BoardChrome";
import { orderFaceLookup } from "@/app/campaigns/[campaignId]/order-faces";
import { litOrderRows, pointerOrderIndex } from "@/lib/battlemap/initiative-rows";
import { hpTone } from "@/lib/dm/gm-tracker-logic";
import { encounterActorName } from "@/lib/i18n/board-display-logic";
import { healthStateLabel } from "@/lib/bestiary/health";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The turn order along the foot of the TV view, big enough to read across
// the room, the turn under way in the middle: the ribbon slides as the turn
// passes, so the table watches it move rather than hunting for the light.
//
// It reads what the screen was sent. A player's screen is never sent a
// hidden creature; a GM who opens the TV on their own seat is, so it is
// left out here as well, with the GM's numbers: the TV shows the table's view.

const HEALTH_RING: Record<string, string> = {
  healthy: "ring-emerald-400/80",
  wounded: "ring-amber-400/80",
  bloodied: "ring-red-500/90",
  "near death": "ring-red-600",
  dead: "ring-stone-600",
};

const BAR: Record<ReturnType<typeof hpTone>, string> = {
  full: "bg-emerald-400",
  hurt: "bg-amber-400",
  bloodied: "bg-red-500",
  down: "bg-stone-600",
};

export function TvInitiative({
  encounter,
  sheets,
  genre,
  aside,
}: {
  encounter: PublicEncounter | null;
  sheets: CharacterSheet[];
  genre?: string | null;
  // The GM's timer, at the ribbon's right end, where the eye already is.
  aside?: ReactNode;
}) {
  const t = useT();
  const viewport = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLOListElement>(null);
  const [shift, setShift] = useState(0);
  const faceOf = useMemo(() => orderFaceLookup(sheets, encounter?.enemies ?? [], genre), [sheets, encounter?.enemies, genre]);
  const ready = Boolean(encounter?.orderReady && encounter.status === "active");
  const order = encounter && ready ? encounter.order : [];
  const lit = encounter && ready ? litOrderRows(order, encounter.turnIndex, encounter.acting, encounter.enemiesUp) : [];
  const up = encounter && ready ? (lit[0] ?? Math.max(0, pointerOrderIndex(order, encounter))) : 0;
  const shown = order.map((entry, at) => ({ entry, at })).filter(({ entry }) => !entry.hidden);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const enemiesById = new Map((encounter?.enemies ?? []).map((enemy) => [enemy.id, enemy]));

  // Centre the turn under way: the strip slides by its plate's offset.
  useLayoutEffect(() => {
    const box = viewport.current;
    const list = strip.current;
    if (!box || !list) return;
    const place = () => {
      const plate = list.querySelector<HTMLElement>(`[data-order-at="${up}"]`) ?? list.querySelector<HTMLElement>("[data-order-at]");
      if (!plate) return;
      // A short order fits whole: it sits in the middle. A long one slides
      // the turn under way to the middle, stopping at its ends.
      if (list.scrollWidth <= box.clientWidth) {
        setShift(-(box.clientWidth - list.scrollWidth) / 2);
        return;
      }
      const centre = plate.offsetLeft + plate.offsetWidth / 2;
      const max = list.scrollWidth - box.clientWidth;
      setShift(Math.max(0, Math.min(max, centre - box.clientWidth / 2)));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    return () => observer.disconnect();
  }, [up, shown.length]);

  if (!encounter || !ready || !shown.length) {
    return null;
  }
  return (
    <section className="tv-initiative animate-fade-up" aria-label={t("Initiative, round {n}", { n: encounter.round })}>
      <p className="tv-initiative-round">
        <span>{t("Round")}</span>
        <span key={encounter.round} className="motion-pop tv-initiative-round-n">{encounter.round}</span>
      </p>
      <div ref={viewport} className="tv-initiative-viewport">
        <ol ref={strip} className="tv-initiative-strip" style={{ transform: `translateX(${-shift}px)` }}>
          {shown.map(({ entry, at }) => {
            const name = encounterActorName(entry, encounter.enemies, t.locale);
            const current = lit.includes(at);
            const sheet = entry.kind === "pc" ? sheetsById.get(entry.id) : undefined;
            const enemy = entry.kind === "enemy" ? enemiesById.get(entry.id) : undefined;
            const out = enemy ? enemy.status !== "alive" : Boolean(sheet?.deathSaves?.dead);
            const health = enemy ? (enemy.status === "alive" ? enemy.health : "dead") : null;
            const hp = sheet ? { current: sheet.currentHp, max: sheet.maxHp } : null;
            return (
              <li
                key={`${entry.id}-${at}`}
                data-order-at={at}
                aria-current={current ? "step" : undefined}
                className={cn("tv-plate", current && "tv-plate-current", out && "tv-plate-out")}
              >
                <span className={cn("tv-plate-face", health && "ring-4", health && HEALTH_RING[health])}>
                  <TokenFace candidates={faceOf(entry)} name={name} enemy={entry.kind === "enemy"} className="size-full"/>
                </span>
                <span className="tv-plate-name">{name}</span>
                {hp ? (
                  <span className="tv-plate-bar" aria-hidden="true">
                    <span className={cn("transition-[width,background-color] duration-[420ms] ease-settle", BAR[hpTone(hp)])} style={{ width: `${Math.max(0, Math.min(100, (hp.current / Math.max(1, hp.max)) * 100))}%` }} />
                  </span>
                ) : health ? (
                  <span className="tv-plate-health">{healthStateLabel(t, health)}</span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      {aside}
    </section>
  );
}
