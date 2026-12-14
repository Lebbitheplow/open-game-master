"use client";

import { useState } from "react";
import { Brain, Hand, Shield, Skull, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { GameIcon } from "@/components/ui/GameIcon";
import { conditionIconKey } from "@/lib/battlemap/condition-glyphs";
import { readiedDisplayLine } from "@/lib/i18n/gm-tracker-display-logic";
import { hpTone, type TrackerRow } from "@/lib/dm/gm-tracker-logic";

// One combatant's line in the GM's fight tracker (gm-tracker-logic.ts): the
// hit point bar, armour class, conditions with a tap to clear each, death
// saves and what they hold readied. Only the seat that runs the fight is
// given a tracker row; the players' tracker keeps its health words.

const TONE_BAR: Record<ReturnType<typeof hpTone>, string> = {
  full: "bg-emerald-500",
  hurt: "bg-amber-400",
  bloodied: "bg-red-500",
  down: "bg-stone-600",
};

// The bar glints when the figure changes, so a hit that lands while the GM
// looks elsewhere still draws the eye (motion-bar in globals.css): keyed by
// the figure, the bar plays its pass of light once for each new one, and not
// for the figure it opened on.
function useChanged(value: string): boolean {
  const [first] = useState(value);
  return value !== first;
}

export function TrackerStats({
  row,
  name = row.entry.name,
  busy,
  onClear,
}: {
  row: TrackerRow;
  name?: string;
  busy: boolean;
  // Clears a condition through the console's clear_condition.
  onClear?: (condition: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const hp = row.hp;
  const changed = useChanged(hp ? `${hp.current}/${hp.max}/${hp.temp}` : "");
  if (!hp && row.ac === null && !row.conditions.length && !row.readied && !row.dying && !row.concentration) {
    return null;
  }
  const tone = hp ? hpTone(hp) : "full";
  const width = hp ? Math.max(0, Math.min(100, (hp.current / Math.max(1, hp.max)) * 100)) : 0;
  const tempWidth = hp && hp.temp ? Math.min(100 - width, (hp.temp / Math.max(1, hp.max)) * 100) : 0;
  return (
    <div className="basis-full space-y-1 pl-8" data-tracker-stats={row.entry.id}>
      {hp || row.ac !== null ? (
        <div className="flex items-center gap-2">
          {hp ? (
            <div
              key={`${hp.current}/${hp.max}/${hp.temp}`}
              className="motion-bar relative h-2 min-w-[5rem] flex-1 overflow-hidden rounded-full bg-stone-800"
              data-changed={changed ? "" : undefined}
              role="meter"
              aria-label={t("Hit points")}
              aria-valuemin={0}
              aria-valuemax={hp.max}
              aria-valuenow={hp.current}
              aria-valuetext={hp.temp ? t("{current} of {max}, {temp} temporary", { current: hp.current, max: hp.max, temp: hp.temp }) : t("{current} of {max}", { current: hp.current, max: hp.max })}
            >
              <span className={cn("absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-[420ms] ease-settle", TONE_BAR[tone])} style={{ width: `${width}%` }} />
              {tempWidth ? (
                <span className="absolute inset-y-0 rounded-full bg-sky-400/80 transition-[width,left] duration-[420ms] ease-settle" style={{ left: `${width}%`, width: `${tempWidth}%` }} />
              ) : null}
            </div>
          ) : null}
          {hp ? (
            <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", tone === "down" ? "text-stone-500" : tone === "bloodied" ? "text-red-300" : "text-stone-300")}>
              {hp.current}/{hp.max}
              {hp.temp ? <span className="text-sky-300"> +{hp.temp}</span> : null}
            </span>
          ) : null}
          {row.ac !== null ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-stone-400" title={t("Armor Class")}>
              <Shield className="size-3" aria-hidden="true" />
              {row.ac}
            </span>
          ) : null}
        </div>
      ) : null}
      {row.dying ? (
        <div role="group" className="motion-pop flex items-center gap-1.5 text-[11px]" aria-label={t("Death saves: {s} successes, {f} failures", { s: row.dying.successes, f: row.dying.failures })}>
          <Skull className="size-3.5 text-red-300" aria-hidden="true" />
          {row.dying.stable ? (
            <span className="text-emerald-300">{t("Stable at 0")}</span>
          ) : (
            <>
              <span className="text-stone-400">{t("Dying")}</span>
              <span className="flex gap-0.5" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <span key={`s${index}`} className={cn("size-2 rounded-full border transition-colors duration-[260ms]", index < row.dying!.successes ? "border-emerald-400 bg-emerald-400" : "border-stone-600")} />
                ))}
              </span>
              <span className="flex gap-0.5" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <span key={`f${index}`} className={cn("size-2 rounded-full border transition-colors duration-[260ms]", index < row.dying!.failures ? "border-red-400 bg-red-400" : "border-stone-600")} />
                ))}
              </span>
            </>
          )}
        </div>
      ) : null}
      {row.conditions.length || row.concentration || row.readied ? (
        <div className="flex flex-wrap gap-1">
          {row.concentration ? (
            <span className="fx-pop inline-flex items-center gap-1 rounded-full border border-violet-800/70 bg-violet-950/40 px-1.5 py-px text-[10px] text-violet-200" title={t("Concentrating")}>
              <Brain className="size-3" aria-hidden="true" />
              {contentName("spells", row.concentration, locale)}
            </span>
          ) : null}
          {row.readied ? (
            <span className="fx-pop inline-flex max-w-full items-center gap-1 rounded-full border border-sky-800/70 bg-sky-950/40 px-1.5 py-px text-[10px] text-sky-200" title={t("Readied: released with their reaction when the trigger comes")}>
              <Hand className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{t("Readied: {what}", { what: readiedDisplayLine(row.readied, locale) })}</span>
            </span>
          ) : null}
          {row.conditions.map((condition) => (
            <span
              key={condition.name}
              className="fx-pop inline-flex max-w-full items-center gap-1 rounded-full border border-amber-900/60 bg-amber-950/30 py-px pl-px pr-0.5 text-[10px] text-amber-300"
              title={condition.note}
            >
              <GameIcon icon={{ kind: "condition", key: conditionIconKey(condition.name) }} size="size-4" />
              <span className="capitalize">{contentName("conditions", condition.name, locale)}</span>
              {condition.rounds ? <span className="text-amber-200/70">{t("{n} rd", { n: condition.rounds })}</span> : null}
              {onClear ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onClear(condition.name)}
                  aria-label={t("Clear {condition} from {name}", { condition: contentName("conditions", condition.name, locale), name })}
                  className="inline-flex size-6 items-center justify-center rounded-full text-amber-200/70 hover:bg-amber-900/40 hover:text-amber-100 disabled:opacity-40 motion-press"
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
