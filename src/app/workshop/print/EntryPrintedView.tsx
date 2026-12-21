"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { entryCard } from "@/lib/book/card-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { RollableText } from "@/app/workshop/print/RollableText";
import { PrintCardControls } from "@/app/workshop/print/PrintCardControls";

// A spell's, item's or feat's printed card, as the creature's printed block
// is for a creature (PrintedBlockView.tsx): the line under its name, its
// labelled lines and its words as a book sets them, the dice in them rolling
// in place for prep, and the card printed or saved as a picture. Built from
// the open draft, so it shows what a save would keep.

export function EntryPrintedView({ kind, name, data }: { kind: "spell" | "item" | "feat"; name: string; data: Record<string, unknown> }) {
  const t = useT();
  const capabilities = useCapabilities();
  const [open, setOpen] = useState(false);
  const card = entryCard(kind, name || t("Unnamed"), data);
  if (card.kind !== "entry") return null;
  return (
    <div className="panel rounded-lg text-xs" data-testid="printed-entry">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="motion-press flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left">
        <span className="font-display tracking-wide text-amber-200/80">{t("The printed card")}</span>
        <span className="text-stone-500">{t("As a book prints it, to roll and print")}</span>
        <ChevronDown className={cn("ml-auto size-3.5 text-stone-500 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? (
        <div className="reveal space-y-2 border-t border-stone-800 px-3 py-2">
          <div>
            <p className="font-display text-sm tracking-wide text-amber-100">{card.name}</p>
            {card.line ? <p className="italic text-stone-400">{t(card.line)}</p> : null}
          </div>
          {card.lines.length ? (
            <dl className="stagger space-y-0.5">
              {card.lines.map((line) => (
                <div key={line.label} className="flex flex-wrap gap-x-1.5">
                  <dt className="font-semibold text-amber-200/80">{t(line.label)}</dt>
                  <dd className="text-stone-300">
                    <RollableText text={line.text} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {card.body ? (
            <p className="whitespace-pre-wrap text-stone-300">
              <RollableText text={card.body} />
            </p>
          ) : (
            <p className="text-stone-500">{t("Nothing written yet. The description below is what the card prints.")}</p>
          )}
          {card.higher ? (
            <p className="text-stone-300">
              <span className="font-semibold text-amber-200/80">{t("At Higher Levels.")} </span>
              <RollableText text={card.higher} />
            </p>
          ) : null}
          {hostOffers(capabilities, "adventureBook") ? (
            <div className="border-t border-stone-800 pt-2">
              <PrintCardControls card={() => entryCard(kind, name || t("Unnamed"), data)} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
