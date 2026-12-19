"use client";

import { useState } from "react";
import { BookOpen, ChevronDown } from "lucide-react";
import { ui } from "@/lib/ui";
import { RulebookDialog } from "@/components/rulebook/RulebookDialog";
import { cn } from "@/lib/cn";
import { useT, useTp } from "@/lib/locale";
import type { PrintedAbility, PrintedBlock } from "@/lib/bestiary/statblock";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { usePublishedReading } from "@/components/usePublishedReading";
import { readingPrinted } from "@/lib/content/published-reading-logic";

// The whole block as the book printed it (src/lib/bestiary/statblock.ts
// printedBlockOf), word for word, each entry marked with who runs it: the
// engine, or the DM. A copy keeps it beside the compact lines the fights
// read, so a vampire's weaknesses or a kraken's Freedom of Movement are
// still there to run after the copy is renamed and saved. A copy names the
// entry it came from and opens its rulebook page over the editor.

// The section titles are the dictionaries' (workshop.bestiary.printed.*).
const SECTIONS: Array<{ key: keyof Omit<PrintedBlock, "legendaryDesc" | "source">; titleKey: string }> = [
  { key: "traits", titleKey: "Traits" },
  { key: "actions", titleKey: "Actions" },
  { key: "bonus", titleKey: "Bonus actions" },
  { key: "reactions", titleKey: "Reactions" },
  { key: "legendary", titleKey: "Legendary actions" },
];

function AbilityRow({ ability }: { ability: PrintedAbility }) {
  const t = useT();
  return (
    <li className="space-y-0.5">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display tracking-wide text-amber-100">{ability.name}.</span>
        <span
          className={cn(
            "rounded-full px-1.5 py-px text-[10px] uppercase tracking-wider",
            ability.engine === "runs" ? "bg-emerald-950/60 text-emerald-300" : "bg-amber-950/50 text-amber-300",
          )}
        >
          {ability.engine === "runs" ? t("the engine runs it") : t("yours to run")}
        </span>
      </p>
      <p className="text-stone-300">{ability.desc}</p>
    </li>
  );
}

// `sourced`: the editor's own line says where the copy came from
// (OriginBar.tsx), so this one does not say it twice. `adjusted`: the block's
// numbers follow the adjustments on it, and are no longer the book's.
export function PrintedBlockView({ draft, sourced = false, adjusted = false }: { draft: MonsterDraft; sourced?: boolean; adjusted?: boolean }) {
  const t = useT();
  const tp = useTp();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const sourceReading = usePublishedReading("monsters", draft.stats.printed?.source, open);
  const printed = draft.stats.printed ? readingPrinted(draft.stats.printed, sourceReading) : undefined;
  if (!printed) {
    return null;
  }
  // Bonus actions are absent on blocks that print none.
  const entries = (key: (typeof SECTIONS)[number]["key"]) => printed[key] ?? [];
  const total = SECTIONS.reduce((sum, section) => sum + entries(section.key).length, 0);
  const unrun = SECTIONS.reduce((sum, section) => sum + entries(section.key).filter((ability) => ability.engine === "text").length, 0);
  return (
    <div className="panel rounded-lg text-xs" data-testid="printed-block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="motion-press flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        <span className="font-display tracking-wide text-amber-200/80">{t("The printed block")}</span>
        <span className="text-stone-500">
          {tp("{total} entry, {unrun} yours to run", "{total} entries, {unrun} yours to run", { count: total, total, unrun })}
        </span>
        <ChevronDown className={cn("ml-auto size-3.5 text-stone-500 transition-transform duration-200", open && "rotate-180")} />
      </button>
      {printed.source && !sourced ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-800 px-3 py-1.5 text-stone-400" data-testid="printed-source">
          <span>
            {t("Copied from {name} ({document}).", {
              name: printed.source.name,
              document: printed.source.document || t("the published books"),
            })}
          </span>
          {printed.source.rulebook ? (
            <button type="button" onClick={() => setReading(true)} className={cn(ui.btnSmall, "motion-press gap-1")}>
              <BookOpen className="size-3.5" /> {t("Read it in the rulebook", { context: "workshop.bestiary.printed.read" })}
            </button>
          ) : null}
          {printed.source.rulebook ? <RulebookDialog open={reading} onOpenChange={setReading} startAt={printed.source.rulebook} /> : null}
        </div>
      ) : null}
      {open ? (
        <div className="reveal space-y-3 border-t border-stone-800 px-3 py-2">
          {adjusted ? <p className="text-stone-500">{t("The book's lines, with the numbers your adjustments gave them.")}</p> : null}
          {SECTIONS.filter((section) => entries(section.key).length).map((section) => (
            <section key={section.key} className="space-y-1.5">
              <h4 className="text-[11px] uppercase tracking-wider text-stone-500">{t(section.titleKey)}</h4>
              {section.key === "legendary" && printed.legendaryDesc ? <p className="text-stone-400">{printed.legendaryDesc}</p> : null}
              <ul className="stagger space-y-2">
                {entries(section.key).map((ability) => (
                  <AbilityRow key={`${section.key}:${ability.name}`} ability={ability} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
