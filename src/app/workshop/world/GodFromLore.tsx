"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, readWrite } from "@/lib/load-state";
import { useT, useTp } from "@/lib/locale";
import type { GodMove } from "@/lib/db/lore-god";
import type { WorldEntity } from "@/lib/db/world-forge";

// On a lore entry about a god: "Make this a god characters can worship"
// (src/lib/db/lore-god.ts). Lore has no favour, no ranks and no place on a
// sheet, so a god written there was written again in Factions. The dialog
// says what moves, who will know of the god and what stays behind before
// anything is done, and offers to join the god of that name when Factions
// has one.
export function GodFromLore({ campaignId, entity, onMade }: { campaignId: string; entity: WorldEntity; onMade: (ref: string) => void }) {
  const t = useT();
  const tp = useTp();
  const [move, setMove] = useState<GodMove | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/campaigns/${campaignId}/world/entities/${encodeURIComponent(entity.ref)}/god`;

  async function look() {
    setBusy(true);
    setError("");
    const read = await readLoad<{ move?: GodMove }>(t, fetch(url), t("What this would change"));
    setBusy(false);
    if (read.payload?.move) setMove(read.payload.move);
    else setError(read.error ?? t("What this would change could not be read."));
  }

  async function make() {
    if (!move) return;
    setBusy(true);
    setError("");
    const sent = await readWrite<{ entity?: { ref?: string } }>(
      t,
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(move.joins ? { join: move.joins.id } : {}) }),
      t("This could not be made a god."),
    );
    setBusy(false);
    if (sent.error !== null) {
      setError(sent.error);
      return;
    }
    setMove(null);
    if (sent.payload?.entity?.ref) onMade(sent.payload.entity.ref);
  }

  const pointing = move
    ? [
        move.links ? tp("{n} link", "{n} links", { count: move.links, n: move.links }) : "",
        move.events ? tp("{n} date on the timeline", "{n} dates on the timeline", { count: move.events, n: move.events }) : "",
        move.secrets ? tp("{n} secret", "{n} secrets", { count: move.secrets, n: move.secrets }) : "",
        move.pins ? tp("{n} mark on the Atlas", "{n} marks on the Atlas", { count: move.pins, n: move.pins }) : "",
      ].filter(Boolean)
    : [];
  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-700/40 bg-amber-950/20 px-3 py-2" aria-label={t("Worship")} data-testid="god-from-lore">
      <p className="min-w-0 flex-1 basis-56 text-xs leading-5 text-stone-300">{t("This is lore about a god. A character can pick one as their patron only when it is a god in Factions.")}</p>
      <KitButton tone="small" className="min-h-10" busy={busy && !move} disabled={busy} onClick={() => void look()}>
        {busy && !move ? null : <Sparkles className="size-3.5" aria-hidden="true" />} {t("Make this a god characters can worship")}
      </KitButton>
      {error && !move ? <PanelError className="reveal basis-full">{error}</PanelError> : null}
      {move ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (open || busy) return;
            setMove(null);
            setError("");
          }}
          title={move.joins ? t("Join this lore to {name}?", { name: move.joins.name }) : t("Make {name} a god?", { name: move.name })}
        >
          <ul className="stagger list-disc space-y-1.5 pl-4 text-sm leading-6 text-stone-300" data-testid="god-move">
            <li>
              {move.joins
                ? t("Factions already has a god called {name}. This entry's text goes under that god's own, and its blanks are filled from here; what it already says stands.", { name: move.joins.name })
                : t("It moves from Lore to Factions with its text, fields, folder, other names, picture, hidden truth and notes. There you can give it ranks and say which deeds it holds dear.")}
            </li>
            {pointing.length ? <li>{t("What points at it follows: {list}.", { list: pointing.join(", ") })}</li> : null}
            <li className={move.secrecy || move.joins?.hidden ? "text-amber-200" : undefined} data-testid="god-move-known">
              {move.joins
                ? move.joins.hidden
                  ? t("The party has not heard of {name}, and still will not have.", { name: move.joins.name })
                  : move.secrecy
                    ? t("The party knows of {name}. This entry's text was not theirs to read, so it goes to the article only you read.", { name: move.joins.name })
                    : t("The party knows of {name} already.", { name: move.joins.name })
                : move.secrecy
                  ? t("Not every player could read this, so it becomes a god the party has not heard of yet. No player sees it until the story names it or you show it in Factions.")
                  : t("The players will see its name in Factions and in the patron god pick, with the start of its text as the line they read. The full text becomes the article, which only you read.")}
            </li>
            <li>{t("The lore entry itself is gone afterwards: there is one {name}, not two. This cannot be undone.", { name: move.name })}</li>
            {move.picture ? <li className="text-amber-200">{move.secrecy && !move.joins?.hidden ? t("Its picture does not come along: the players would see it. Save it first if you want to keep it.") : t("Its picture does not come along: that god has one. Save it first if you want to keep it.")}</li> : null}
            {move.tags ? <li className="text-amber-200">{t("Its tags do not come along: the players would see them.")}</li> : null}
            {move.pdf ? <li className="text-amber-200">{t("Its attached PDF does not come along. Save the file first if you want to keep it.")}</li> : null}
            {move.labels ? <li className="text-amber-200">{tp("{n} label on a prepared battle map opens this entry. It keeps its words and stops opening anything.", "{n} labels on prepared battle maps open this entry. They keep their words and stop opening anything.", { count: move.labels, n: move.labels })}</li> : null}
          </ul>
          {error ? <PanelError className="reveal mt-2">{error}</PanelError> : null}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <KitButton
              className="min-h-10"
              disabled={busy}
              onClick={() => {
                setMove(null);
                setError("");
              }}
            >
              {t("Leave it as lore")}
            </KitButton>
            <KitButton tone="primary" className="min-h-10" busy={busy} disabled={busy} onClick={() => void make()}>
              {move.joins ? t("Join them") : t("Make it a god")}
            </KitButton>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}
