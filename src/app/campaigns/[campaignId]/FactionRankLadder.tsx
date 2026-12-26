"use client";

import { ChevronDown, Lock, Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { REPUTATION_MAX, REPUTATION_MIN, reputationLabel } from "@/lib/dm/faction-logic";
import { type FactionRank } from "@/lib/dm/faction-ranks-logic";
import { formatPrice } from "@/lib/srd/currency";
import { useT } from "@/lib/locale";
import { KitButton } from "./PanelKit";

// A faction card's ranks and, for a god, each worshipper's favour (src/lib/
// dm/faction-ranks-logic.ts). The rank held is lit and pops in when it
// changes; the next one up is marked so the table sees what it is working
// toward. The GM's ladder sets standing (or one worshipper's favour) and
// the server settles the ranks it crosses.

export type RankView = Omit<FactionRank, "hook"> & { hook?: string };
// nextRankId arrives from a host with private favour.
export type Worshipper = { id: string; name: string; favour: number; patron: boolean; rankId: string | null; nextRankId?: string | null };

const STEPS = Array.from({ length: REPUTATION_MAX - REPUTATION_MIN + 1 }, (_, index) => REPUTATION_MIN + index);
const signed = (step: number) => `${step > 0 ? "+" : ""}${step}`;

function perks(t: ReturnType<typeof useT>, rank: RankView): string[] {
  const out: string[] = [];
  if (rank.title) out.push(t("Title: {title}", { title: rank.title }));
  if (rank.priceShift) out.push(rank.priceShift < 0 ? t("{n}% off at members' shops", { n: -rank.priceShift }) : t("Members charge {n}% more", { n: rank.priceShift }));
  if (rank.stock.length) out.push(t("Members sell: {items}", { items: rank.stock.map((item) => `${item.name} (${formatPrice(item.priceCp)})`).join(", ") }));
  if (rank.gift) out.push(t("Gift: {item}", { item: rank.gift.name }));
  if (rank.blessing) out.push(rank.at > 0 ? t("Blessing: {name}", { name: rank.blessing.name }) : t("Curse: {name}", { name: rank.blessing.name }));
  return out;
}

// The ladder of steps itself: one button a step, lit up to where they stand.
export function StandingSteps({
  standing,
  ranks,
  enabled,
  label,
  onSet,
}: {
  standing: number;
  ranks: readonly RankView[];
  enabled: boolean;
  label: string;
  onSet: (step: number) => void;
}) {
  const t = useT();
  const rankAt = new Map(ranks.map((rank) => [rank.at, rank]));
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label={label} title={t("The party is {word} to them", { word: reputationLabel(t, standing) })}>
      {STEPS.map((step) => (
        <button
          key={step}
          type="button"
          disabled={!enabled}
          onClick={() => onSet(step)}
          aria-label={rankAt.has(step) ? t("Standing {step}: {rank}", { step: signed(step), rank: rankAt.get(step)!.name }) : t("Standing {step}", { step: signed(step) })}
          aria-pressed={step === standing}
          className={cn(
            "bar-ease relative h-2.5 w-3.5 rounded-sm enabled:hover:brightness-125 motion-press",
            step === 0 ? "bg-stone-600" : step < 0 ? (step >= standing ? "bg-red-500/80" : "bg-stone-800") : step <= standing ? "bg-amber-400" : "bg-stone-800",
            rankAt.has(step) && "ring-1 ring-offset-1 ring-offset-stone-950",
            rankAt.has(step) && (step > 0 ? "ring-amber-300/70" : "ring-red-400/70"),
          )}
        />
      ))}
      <span key={standing} className="count-pop ml-1 text-[11px] text-stone-400">{reputationLabel(t, standing)}</span>
    </div>
  );
}

export function FactionRankLadder({ ranks, rankId, nextRankId }: { ranks: readonly RankView[]; rankId: string | null; nextRankId: string | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!ranks.length) {
    return null;
  }
  const held = ranks.find((rank) => rank.id === rankId) ?? null;
  return (
    <div className="mt-1 flex flex-col items-start gap-1" data-faction-ranks="">
      {held ? (
        <p key={held.id} className="count-pop text-xs text-amber-200" data-rank-held={held.id}>
          {held.at > 0 ? t("Rank: {name}", { name: held.name }) : t("Marked as: {name}", { name: held.name })}
        </p>
      ) : null}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
        className="pk-tap inline-flex items-center gap-1 rounded text-[11px] text-stone-400 hover:text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
      >
        <ChevronDown aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        {t("What its ranks bring")}
      </button>
      {open ? (
        <ul id={listId} className="stagger mt-1 w-full space-y-1">
          {[...ranks].sort((a, b) => b.at - a.at).map((rank) => (
            <li
              key={rank.id}
              className={cn(
                "rounded border px-1.5 py-1 text-[11px] transition-colors",
                rank.id === rankId ? "border-amber-400/70 bg-amber-500/10 text-amber-100" : "border-stone-800 text-stone-400",
              )}
            >
              <span className="font-medium text-stone-200">{signed(rank.at)} {rank.name}</span>
              {rank.id === nextRankId ? <span className="ml-1 text-amber-300/80">{t("next")}</span> : null}
              {perks(t, rank).length ? <span className="block">{perks(t, rank).join(" · ")}</span> : null}
              {rank.hook ? <span className="block italic text-violet-300/80">{t("Opens: {hook}", { hook: rank.hook })}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// A god's worshippers. The reader's own characters (every one, for whoever
// steers the story) carry their favour and rank; the rest are named and no
// more, which is all the server sends of them. `keptPrivate`: the host keeps
// them so, and the reader is told it.
export function WorshipperFavour({
  worshippers,
  faithful = [],
  ranks,
  steersStory,
  keptPrivate = false,
  onSet,
}: {
  worshippers: readonly Worshipper[];
  faithful?: ReadonlyArray<{ id: string; name: string }>;
  ranks: readonly RankView[];
  steersStory: boolean;
  keptPrivate?: boolean;
  onSet: (characterId: string, step: number) => void;
}) {
  const t = useT();
  const others = faithful.filter((entry) => !worshippers.some((worshipper) => worshipper.id === entry.id));
  if (!worshippers.length && !others.length) {
    return <p className="mt-1 text-[11px] text-stone-500">{t("Nobody worships this god yet. A player names a patron on their character's sheet.")}</p>;
  }
  return (
    <div className="mt-1 space-y-1">
      {worshippers.length ? (
        <ul className="stagger space-y-1">
          {worshippers.map((worshipper) => {
            const rank = ranks.find((entry) => entry.id === worshipper.rankId) ?? null;
            return (
              <li key={worshipper.id} className="reveal">
                <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-stone-300">
                  <span className="font-medium">{worshipper.name}</span>
                  {!worshipper.patron ? <span className="text-stone-500">{t("(not a worshipper)")}</span> : null}
                  {rank ? (
                    <span key={rank.id} className="count-pop text-amber-200">
                      {rank.name}
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <StandingSteps
                    standing={worshipper.favour}
                    ranks={ranks}
                    enabled={steersStory}
                    label={t("{name}'s favour", { name: worshipper.name })}
                    onSet={(step) => onSet(worshipper.id, step)}
                  />
                  {/* The ladder's steps are too small for a finger; these are not. */}
                  {steersStory ? (
                    <span className="flex items-center gap-0.5">
                      <KitButton tone="icon" always disabled={worshipper.favour <= REPUTATION_MIN} aria-label={t("Lower {name}'s favour", { name: worshipper.name })} onClick={() => onSet(worshipper.id, worshipper.favour - 1)}>
                        <Minus className="size-3.5" />
                      </KitButton>
                      <KitButton tone="icon" always disabled={worshipper.favour >= REPUTATION_MAX} aria-label={t("Raise {name}'s favour", { name: worshipper.name })} onClick={() => onSet(worshipper.id, worshipper.favour + 1)}>
                        <Plus className="size-3.5" />
                      </KitButton>
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {worshippers.length && keptPrivate && !steersStory ? (
        <p className="flex items-center gap-1 text-[11px] text-stone-500" data-favour-private="">
          <Lock aria-hidden className="size-3 shrink-0" />
          {t("Only you and whoever runs the story see this favour.")}
        </p>
      ) : null}
      {others.length ? (
        <p className="reveal text-[11px] text-stone-400" data-faithful="">
          {t("Worshipped by {names}", { names: others.map((entry) => entry.name).join(", ") })}
        </p>
      ) : null}
    </div>
  );
}
