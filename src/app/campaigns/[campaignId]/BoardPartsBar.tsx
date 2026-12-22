"use client";

import { Cog, Hand } from "lucide-react";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { canGoOff, type MovingPart } from "@/lib/battlemap/moving-parts";
import type { ViewPart } from "@/lib/battlemap/view-parts";

// What can be worked on this board, as buttons under it: for a player, the
// levers and ways their character stands beside; for a GM, every moving part
// of the map, to set off or put back when the story says so. Drawn only when
// there is one. Real buttons, so a keyboard and a screen reader reach what
// the board only shows as pictures.

const BUTTON =
  "motion-press inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-left disabled:opacity-50 pointer-coarse:min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60";

export function usePartName(): (part: ViewPart) => string {
  const t = useT();
  // A part whose name the players have not earned (view-parts.ts).
  return (part) => part.name || (part.mark === "way" ? t("the hidden way") : part.mark === "lever" ? t("the lever") : t("the mechanism"));
}

export function BoardPartsBar({ inReach, all, busy, onUse, onDeed }: { inReach: readonly ViewPart[]; all: readonly MovingPart[] | null; busy: boolean; onUse: (partId: string) => void; onDeed: (partId: string, deed: "go" | "back") => void }) {
  const t = useT();
  const nameOf = usePartName();
  const offered = hostOffers(useCapabilities(), "movingParts");
  if (!offered || (!inReach.length && !all?.length)) {
    return null;
  }
  return (
    <div role="group" aria-label={all ? t("Moving parts of this map") : t("Within reach")} className="board-parts reveal flex flex-wrap items-center gap-1.5">
      {all ? (
        <>
          <span className="flex items-center gap-1 text-[11px] text-stone-400">
            <Cog className="size-3.5" aria-hidden="true" />
            {t("Moving parts")}
          </span>
          {all.map((part) => {
            const back = part.state.on && part.after !== "again";
            const spent = !back && !canGoOff(part);
            const verb = part.state.off ? t("Turned off") : part.state.due !== null ? t("About to go") : spent ? t("Done") : back ? t("Put it back") : t("Do it now");
            return (
              <button
                key={part.id}
                type="button"
                disabled={busy || spent || part.state.off}
                onClick={() => onDeed(part.id, back ? "back" : "go")}
                aria-label={t("{verb}: {name}", { verb, name: part.name })}
                className={`${BUTTON} border-violet-500/40 bg-violet-950/30 hover:border-violet-400/70`}
              >
                <span className="min-w-0 truncate text-xs text-stone-200">{part.name}</span>
                <span className="shrink-0 text-[11px] text-violet-300">{verb}</span>
              </button>
            );
          })}
        </>
      ) : (
        inReach.map((part) => (
          <button key={part.id} type="button" disabled={busy} onClick={() => onUse(part.id)} className={`${BUTTON} motion-pop border-amber-600/60 bg-amber-950/40 hover:border-amber-400/80`}>
            <Hand className="size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
            <span className="min-w-0 truncate text-xs text-amber-100">{part.mark === "way" ? t("Go through: {name}", { name: nameOf(part) }) : t("Use: {name}", { name: nameOf(part) })}</span>
          </button>
        ))
      )}
    </div>
  );
}
